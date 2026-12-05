import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express from 'express';
import type { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type {
  ClaimVerificationResponse,
  CrisisCategory,
  CrisisRecord,
  DeepFactCheckResponse,
  GroundedSource,
  HazardEvent,
  IntelligenceFeedResponse,
  SeverityLabel,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Free-tier optimized Gemini models
const MODEL_FAST_LITE = 'gemini-3.1-flash-lite';
const MODEL_SEARCH_FLASH = 'gemini-4-hydrogen';

let cachedAiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

// Cache schedules: Daily AI Briefing (24 hours, persisted to disk) & Free Public Hazards (15 minutes)
const CRISIS_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const HAZARD_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const BRIEFING_CACHE_DIR = path.resolve(__dirname, '.data');
const BRIEFING_CACHE_FILE = path.resolve(BRIEFING_CACHE_DIR, 'daily-briefing-cache.json');

interface PersistedBriefingPayload {
  timestamp: number;
  crises: CrisisRecord[];
  executiveBrief: string;
  globalSources: GroundedSource[];
  modelUsed: string;
}

function loadPersistedBriefing(): PersistedBriefingPayload | null {
  try {
    if (!fs.existsSync(BRIEFING_CACHE_FILE)) return null;
    const raw = fs.readFileSync(BRIEFING_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedBriefingPayload>;
    if (
      typeof parsed?.timestamp === 'number' &&
      Array.isArray(parsed?.crises) &&
      parsed.crises.length > 0 &&
      typeof parsed?.executiveBrief === 'string'
    ) {
      return {
        timestamp: parsed.timestamp,
        crises: parsed.crises,
        executiveBrief: parsed.executiveBrief,
        globalSources: Array.isArray(parsed.globalSources) ? parsed.globalSources : [],
        modelUsed: typeof parsed.modelUsed === 'string' ? parsed.modelUsed : MODEL_FAST_LITE,
      };
    }
  } catch (err) {
    console.warn('[cache] Could not load persisted daily briefing:', err);
  }
  return null;
}

function savePersistedBriefing(payload: PersistedBriefingPayload): void {
  try {
    fs.mkdirSync(BRIEFING_CACHE_DIR, { recursive: true });
    const tempFile = `${BRIEFING_CACHE_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tempFile, BRIEFING_CACHE_FILE);
  } catch (err) {
    console.warn('[cache] Could not persist daily briefing to disk:', err);
  }
}

function verifyCronSecret(req: Request): { ok: boolean; status: number; error?: string } {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) {
    return {
      ok: false,
      status: 503,
      error: 'CRON_SECRET is not configured on the server.',
    };
  }

  const authHeader = req.header('authorization') || '';
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const suppliedSecret = (
    bearerMatch?.[1] ||
    req.header('x-cron-secret') ||
    ''
  ).trim();

  if (!suppliedSecret) {
    return {
      ok: false,
      status: 401,
      error: 'Missing cron authorization secret.',
    };
  }

  const expectedDigest = crypto.createHash('sha256').update(configuredSecret).digest();
  const suppliedDigest = crypto.createHash('sha256').update(suppliedSecret).digest();
  if (!crypto.timingSafeEqual(expectedDigest, suppliedDigest)) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid cron authorization secret.',
    };
  }

  return { ok: true, status: 200 };
}

let cachedCrisesPayload: PersistedBriefingPayload | null = loadPersistedBriefing();

let inflightIntelPromise: Promise<PersistedBriefingPayload & { cached: boolean }> | null = null;

let cachedHazardsPayload: {
  timestamp: number;
  hazards: HazardEvent[];
} | null = null;

function isQuotaError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  return (
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.toLowerCase().includes('quota')
  );
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  if (isQuotaError(err)) {
    return 'Gemini API quota or rate limit reached (429). Live USGS and NASA hazard feeds remain active—wait a moment and retry, or select a billing-enabled API key in Settings > Secrets for higher quota.';
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('403') || raw.includes('PERMISSION_DENIED')) {
    return 'Gemini API key was rejected (400/403). Please verify your API key in Settings > Secrets.';
  }
  // Strip raw JSON payloads if the SDK serialized an API error object
  if (raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } };
      if (parsed?.error?.message) {
        return parsed.error.message;
      }
    } catch {
      // fall through
    }
  }
  return raw.length > 220 ? `${raw.slice(0, 220)}…` : raw;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithRetryAndFallback(options: {
  contents: string;
  models: Array<{
    model: string;
    thinkingLevel?: ThinkingLevel;
    useSearch?: boolean;
  }>;
}): Promise<{ response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>; modelUsed: string }> {
  const ai = getAiClient();
  let lastError: unknown;

  for (let i = 0; i < options.models.length; i++) {
    const attempt = options.models[i];
    const config: Record<string, unknown> = {};
    if (attempt.useSearch !== false) {
      config.tools = [{ googleSearch: {} }];
    }
    if (attempt.thinkingLevel) {
      config.thinkingConfig = { thinkingLevel: attempt.thinkingLevel };
    }

    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: options.contents,
        config,
      });
      return { response, modelUsed: attempt.model };
    } catch (err) {
      lastError = err;
      if (isQuotaError(err) && i < options.models.length - 1) {
        // Brief backoff before trying the next fallback model
        await sleep(900 * (i + 1));
        continue;
      }
      if (i < options.models.length - 1) {
        continue;
      }
    }
  }

  throw lastError;
}

function severityFromScore(score: number): SeverityLabel {
  if (score >= 80) return 'Critical';
  if (score >= 60) return 'Severe';
  if (score >= 40) return 'Elevated';
  return 'Guarded';
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function extractGroundingSources(response: unknown): GroundedSource[] {
  const res = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      };
    }>;
  };
  const chunks = res?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: GroundedSource[] = [];

  for (const chunk of chunks) {
    const uri = chunk?.web?.uri?.trim();
    const title = chunk?.web?.title?.trim();
    if (!uri || !/^https?:\/\//i.test(uri) || seen.has(uri)) continue;
    seen.add(uri);
    let hostname = '';
    try {
      hostname = new URL(uri).hostname.replace(/^www\./, '');
    } catch {
      hostname = 'Web Source';
    }
    sources.push({
      title: title || hostname,
      url: uri,
      source: hostname,
    });
  }
  return sources;
}

function extractJsonFromText<T>(rawText: string | undefined): T {
  if (!rawText) {
    throw new Error('Empty response received from intelligence model.');
  }
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('Unable to parse structured JSON from intelligence response.');
  }
}

function matchSourcesForTopic(
  allSources: GroundedSource[],
  keywords: string[],
  fallbackOffset: number
): GroundedSource[] {
  const normalizedKeys = keywords
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);

  const scored = allSources.map((src) => {
    const hay = `${src.title} ${src.source ?? ''} ${src.url}`.toLowerCase();
    let hits = 0;
    for (const kw of normalizedKeys) {
      if (hay.includes(kw)) hits += 1;
    }
    return { src, hits };
  });

  const matched = scored
    .filter((item) => item.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .map((item) => item.src)
    .slice(0, 4);

  if (matched.length >= 2) return matched;
  if (allSources.length === 0) return [];

  const fallback: GroundedSource[] = [...matched];
  for (let i = 0; i < allSources.length && fallback.length < 3; i++) {
    const pick = allSources[(fallbackOffset + i) % allSources.length];
    if (!fallback.some((s) => s.url === pick.url)) {
      fallback.push(pick);
    }
  }
  return fallback;
}

function normalizeCrisis(
  raw: Record<string, unknown>,
  idx: number,
  groundedSources: GroundedSource[],
  isCustomScan = false
): CrisisRecord {
  const threatScore = clamp(Math.round(Number(raw.threatScore) || 55), 0, 100);
  const categoryRaw = String(raw.category || 'conflict').toLowerCase();
  const category: CrisisCategory =
    categoryRaw === 'disaster' ||
    categoryRaw === 'existential' ||
    categoryRaw === 'cyber'
      ? categoryRaw
      : 'conflict';

  const coords = (raw.coordinates as { lat?: number; lng?: number } | undefined) ?? {};
  const lat = clamp(Number(coords.lat) || 20, -80, 80);
  const lng = clamp(Number(coords.lng) || 10, -180, 180);

  const isoRaw = Array.isArray(raw.countryIsoNumeric) ? raw.countryIsoNumeric : [];
  const countryIsoNumeric = isoRaw
    .map((code) => String(code).replace(/\D/g, '').padStart(3, '0'))
    .filter((code) => code.length === 3);

  const title = String(raw.title || `Global Situation ${idx + 1}`).trim();
  const region = String(raw.region || 'Global').trim();
  const country = String(raw.country || region).trim();

  const relevantSources = matchSourcesForTopic(
    groundedSources,
    [title, region, country],
    idx * 2
  );

  const rawStories = Array.isArray(raw.stories) ? raw.stories : [];
  const stories: GroundedSource[] = [];
  for (const s of rawStories) {
    const item = s as Record<string, unknown>;
    const url = typeof item.url === 'string' && /^https?:\/\//i.test(item.url) ? item.url : '';
    if (url) {
      stories.push({
        title: String(item.title || 'Breaking Report'),
        url,
        source: String(item.source || new URL(url).hostname.replace(/^www\./, '')),
        publishedHint: item.publishedHint ? String(item.publishedHint) : undefined,
      });
    }
  }
  for (const g of relevantSources) {
    if (!stories.some((existing) => existing.url === g.url)) {
      stories.push(g);
    }
  }

  const rawFacts = Array.isArray(raw.verifiedFacts) ? raw.verifiedFacts : [];
  const verifiedFacts = rawFacts.slice(0, 5).map((f, fIdx) => {
    const item = f as Record<string, unknown>;
    const fallbackSrc = stories[fIdx % Math.max(1, stories.length)];
    return {
      statement: String(item.statement || f || ''),
      sourceTitle: String(item.sourceTitle || fallbackSrc?.source || 'Verified Reporting'),
      sourceUrl:
        typeof item.sourceUrl === 'string' && /^https?:\/\//i.test(item.sourceUrl)
          ? item.sourceUrl
          : fallbackSrc?.url,
    };
  });

  const rawMistruths = Array.isArray(raw.mistruths) ? raw.mistruths : [];
  const mistruths = rawMistruths.slice(0, 4).map((m, mIdx) => {
    const item = m as Record<string, unknown>;
    const verdictRaw = String(item.verdict || 'Misleading');
    const verdict: 'False' | 'Misleading' | 'Unverified' =
      verdictRaw === 'False' || verdictRaw === 'Unverified' ? verdictRaw : 'Misleading';
    const fallbackSrc = stories[(mIdx + 1) % Math.max(1, stories.length)];
    return {
      claim: String(item.claim || ''),
      verdict,
      debunkNote: String(item.debunkNote || ''),
      sourceTitle: String(item.sourceTitle || fallbackSrc?.source || 'Fact-Check Context'),
      sourceUrl:
        typeof item.sourceUrl === 'string' && /^https?:\/\//i.test(item.sourceUrl)
          ? item.sourceUrl
          : fallbackSrc?.url,
    };
  });

  const rawPlayers = Array.isArray(raw.keyPlayers) ? raw.keyPlayers : [];
  const keyPlayers = rawPlayers.slice(0, 4).map((p) => {
    const item = p as Record<string, unknown>;
    return {
      name: String(item.name || 'Key Stakeholder'),
      role: String(item.role || 'Regional Actor'),
      affiliation: String(item.affiliation || 'Institutional'),
      statedStance: String(item.statedStance || 'Publicly documented policy position.'),
    };
  });

  const rawDrivers = Array.isArray(raw.scoreDrivers) ? raw.scoreDrivers : [];
  const scoreDrivers = rawDrivers
    .slice(0, 3)
    .map((d) => String(d).trim())
    .filter(Boolean);

  const rawSeries = Array.isArray(raw.trendSeries) ? raw.trendSeries : [];
  const sentimentPolarity = clamp(Math.round(Number(raw.sentimentPolarity) || -45), -100, 100);
  const trendSeries =
    rawSeries.length >= 4
      ? rawSeries.slice(0, 7).map((pt, pIdx) => {
          const item = pt as Record<string, unknown>;
          return {
            day: String(item.day || `D-${6 - pIdx}`),
            score: clamp(Math.round(Number(item.score) || threatScore), 0, 100),
            sentiment: clamp(Math.round(Number(item.sentiment) || sentimentPolarity), -100, 100),
          };
        })
      : Array.from({ length: 7 }, (_, i) => ({
          day: i === 6 ? 'Today' : `D-${6 - i}`,
          score: clamp(threatScore - (6 - i), 10, 100),
          sentiment: clamp(sentimentPolarity + (6 - i) * 2, -100, 100),
        }));

  const idBase = String(raw.id || title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  return {
    id: isCustomScan ? `scan-${idBase}-${Date.now()}` : idBase || `crisis-${idx + 1}`,
    title,
    category,
    region,
    country,
    countryIsoNumeric,
    coordinates: { lat, lng },
    threatScore,
    severityLabel: severityFromScore(threatScore),
    trendDelta24h: clamp(Math.round(Number(raw.trendDelta24h) || 0), -20, 20),
    summary: String(raw.summary || '').trim(),
    scoreDrivers:
      scoreDrivers.length === 3
        ? scoreDrivers
        : [
            'Active humanitarian and infrastructure disruption tracked across primary wire reports.',
            'Recent escalation velocity and cross-border spillover risk remain elevated.',
            'Public and media sentiment polarity indicates sustained high-alert coverage.',
          ],
    sentimentPolarity,
    sentimentLabel: String(
      raw.sentimentLabel ||
        (sentimentPolarity <= -60
          ? 'High Alarm'
          : sentimentPolarity <= -25
            ? 'Elevated Tension'
            : sentimentPolarity <= 15
              ? 'Cautious'
              : 'Stabilizing')
    ),
    trendSeries,
    keyPlayers,
    verifiedFacts,
    mistruths,
    stories: stories.slice(0, 5),
    isCustomScan,
  };
}

async function fetchFreePublicHazards(forceRefresh = false): Promise<HazardEvent[]> {
  if (
    !forceRefresh &&
    cachedHazardsPayload &&
    Date.now() - cachedHazardsPayload.timestamp < HAZARD_CACHE_TTL_MS
  ) {
    return cachedHazardsPayload.hazards;
  }

  const [usgsResult, nasaResult, cisaResult] = await Promise.allSettled([
    fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson', {
      signal: AbortSignal.timeout(7000),
    }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`USGS HTTP ${r.status}`)))),
    fetch('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=24', {
      signal: AbortSignal.timeout(7000),
    }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`NASA EONET HTTP ${r.status}`)))),
    fetch(
      'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
      {
        signal: AbortSignal.timeout(7000),
      }
    ).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`CISA KEV HTTP ${r.status}`)))),
  ]);

  const hazards: HazardEvent[] = [];

  if (usgsResult.status === 'fulfilled' && Array.isArray(usgsResult.value?.features)) {
    const quakes = usgsResult.value.features
      .filter((f: any) => f?.geometry?.coordinates?.length >= 2 && f?.properties?.mag != null)
      .sort((a: any, b: any) => (b.properties.mag ?? 0) - (a.properties.mag ?? 0))
      .slice(0, 14);

    for (const f of quakes) {
      const mag = Number(f.properties.mag);
      const depth = Number(f.geometry.coordinates[2] ?? 0);
      const severityScore = clamp(Math.round((mag - 3.5) * 20), 30, 96);
      hazards.push({
        id: `usgs-${f.id}`,
        source: 'USGS',
        title: String(f.properties.place || `M${mag.toFixed(1)} Seismic Event`),
        hazardType: 'Earthquake',
        magnitudeLabel: `M${mag.toFixed(1)} · ${Math.round(depth)} km depth`,
        severityScore,
        coordinates: {
          lat: Number(f.geometry.coordinates[1]),
          lng: Number(f.geometry.coordinates[0]),
        },
        timestamp: new Date(f.properties.time || Date.now()).toISOString(),
        url: String(f.properties.url || 'https://earthquake.usgs.gov/'),
      });
    }
  }

  if (nasaResult.status === 'fulfilled' && Array.isArray(nasaResult.value?.events)) {
    for (const ev of nasaResult.value.events.slice(0, 14)) {
      const latestGeom = Array.isArray(ev.geometry) ? ev.geometry[ev.geometry.length - 1] : null;
      if (!latestGeom || !Array.isArray(latestGeom.coordinates)) continue;
      let lng = 0;
      let lat = 0;
      if (latestGeom.type === 'Point') {
        lng = Number(latestGeom.coordinates[0]);
        lat = Number(latestGeom.coordinates[1]);
      } else if (
        latestGeom.type === 'Polygon' &&
        Array.isArray(latestGeom.coordinates[0]?.[0])
      ) {
        lng = Number(latestGeom.coordinates[0][0][0]);
        lat = Number(latestGeom.coordinates[0][0][1]);
      } else {
        continue;
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const catTitle = String(ev.categories?.[0]?.title || 'Natural Hazard');
      const severityScore =
        /volcano|storm|cyclone|wildfire/i.test(catTitle) ? 68 : 54;
      const sourceUrl =
        ev.sources?.[0]?.url || ev.link || 'https://eonet.gsfc.nasa.gov/';

      hazards.push({
        id: `eonet-${ev.id}`,
        source: 'NASA EONET',
        title: String(ev.title || catTitle),
        hazardType: catTitle,
        magnitudeLabel: latestGeom.magnitudeValue
          ? `${latestGeom.magnitudeValue} ${latestGeom.magnitudeUnit || ''}`.trim()
          : 'Active Satellite Track',
        severityScore,
        coordinates: { lat, lng },
        timestamp: String(latestGeom.date || new Date().toISOString()),
        url: String(sourceUrl),
      });
    }
  }

  if (
    cisaResult.status === 'fulfilled' &&
    Array.isArray(cisaResult.value?.vulnerabilities)
  ) {
    const recentKev = [...cisaResult.value.vulnerabilities]
      .sort((a: any, b: any) =>
        String(b.dateAdded || '').localeCompare(String(a.dateAdded || ''))
      )
      .slice(0, 10);

    for (const v of recentKev) {
      const cveId = String(v.cveID || '').trim();
      if (!/^CVE-\d{4}-\d{4,}$/i.test(cveId)) continue;
      const ransomwareLinked = String(v.knownRansomwareCampaignUse || '') === 'Known';
      const vendor = String(v.vendorProject || '').trim();
      const product = String(v.product || '').trim();
      const vulnName = String(v.vulnerabilityName || 'Actively Exploited Vulnerability').trim();
      const dueDate = String(v.dueDate || '').trim();
      const dateAdded = String(v.dateAdded || new Date().toISOString().slice(0, 10));

      hazards.push({
        id: `cisa-${cveId.toLowerCase()}`,
        source: 'CISA KEV',
        title: `${vendor} ${product} — ${vulnName}`.trim(),
        hazardType: ransomwareLinked
          ? 'Ransomware-Linked Exploit'
          : 'Actively Exploited Flaw',
        magnitudeLabel: dueDate ? `${cveId} · Due ${dueDate}` : cveId,
        severityScore: ransomwareLinked ? 78 : 66,
        coordinates: { lat: 38.9, lng: -77.0 },
        timestamp: new Date(dateAdded).toISOString(),
        url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cveId)}`,
        isCyberAdvisory: true,
        cveId,
        ransomwareLinked,
      });
    }
  }

  hazards.sort((a, b) => b.severityScore - a.severityScore);
  cachedHazardsPayload = {
    timestamp: Date.now(),
    hazards,
  };
  return hazards;
}

async function fetchLiveCrisesIntel(forceRefresh = false, hazards: HazardEvent[]) {
  if (
    !forceRefresh &&
    cachedCrisesPayload &&
    Date.now() - cachedCrisesPayload.timestamp < CRISIS_CACHE_TTL_MS
  ) {
    return { ...cachedCrisesPayload, cached: true };
  }

  if (!forceRefresh && inflightIntelPromise) {
    return inflightIntelPromise;
  }

  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets.'
    );
  }

  const runPromise = (async () => {
    const today = new Date().toISOString().slice(0, 10);
    const topHazardHint = hazards[0]
      ? `Current notable USGS/NASA hazard: ${hazards[0].title} (${hazards[0].magnitudeLabel}).`
      : '';

    const prompt = `You are a neutral geopolitical, cybersecurity, humanitarian, and systemic-risk analyst. Today is ${today}. ${topHazardHint}
Using live Google Search results, identify and rank the 9 most significant active global crises right now spanning:
- Armed conflicts & wars (category: "conflict", 3 items)
- Major ongoing natural disasters & climate emergencies (category: "disaster", 2 items)
- Major recent hacks, ransomware disruptions, critical infrastructure intrusions, or large-scale data breaches (category: "cyber", 2 items)
- Active existential or systemic global threats such as nuclear risks, biosecurity alerts, or global climate/food tipping points (category: "existential", 2 items)

Score every item on a unified 0 to 100 global threat index reflecting humanitarian/operational impact, escalation velocity, public/media sentiment stress, and systemic reach.
Maintain strict neutrality on key players: describe each stakeholder's formal role, affiliation, and publicly stated stance (and official attribution status for cyber incidents) without partisan bias or ranking individuals as "most harmful".

Return ONLY a valid JSON object with this exact structure (no prose outside JSON):
{
  "executiveBrief": "Two crisp neutral sentences (under 40 words) summarizing today's highest-ranked global risks across conflicts, disasters, cyber incidents, and systemic threats.",
  "crises": [
    {
      "id": "short-slug",
      "title": "Concise Crisis Title",
      "category": "conflict" | "disaster" | "cyber" | "existential",
      "region": "Geographic Region",
      "country": "Primary Country or Global",
      "countryIsoNumeric": ["804"],
      "coordinates": { "lat": 48.37, "lng": 31.16 },
      "threatScore": 88,
      "trendDelta24h": 2,
      "summary": "Two concise neutral sentences summarizing current status.",
      "scoreDrivers": [
        "Driver 1 explaining humanitarian or physical impact",
        "Driver 2 explaining recent escalation velocity",
        "Driver 3 explaining public/media sentiment or systemic spillover"
      ],
      "sentimentPolarity": -72,
      "sentimentLabel": "High Alarm",
      "trendSeries": [
        { "day": "D-6", "score": 83, "sentiment": -65 },
        { "day": "D-5", "score": 84, "sentiment": -66 },
        { "day": "D-4", "score": 85, "sentiment": -68 },
        { "day": "D-3", "score": 86, "sentiment": -70 },
        { "day": "D-2", "score": 86, "sentiment": -71 },
        { "day": "D-1", "score": 87, "sentiment": -72 },
        { "day": "Today", "score": 88, "sentiment": -72 }
      ],
      "keyPlayers": [
        {
          "name": "Institution, Leader, or Bloc",
          "role": "Official Role",
          "affiliation": "Country or Organization",
          "statedStance": "Neutral one-sentence summary of publicly stated position."
        }
      ],
      "verifiedFacts": [
        { "statement": "Concrete verified fact from current reporting.", "sourceTitle": "Outlet or Agency Name" }
      ],
      "mistruths": [
        {
          "claim": "Specific circulating false or misleading claim.",
          "verdict": "False" | "Misleading" | "Unverified",
          "debunkNote": "Concise evidence-based correction."
        }
      ]
    }
  ]
}
Provide accurate ISO-3166-1 numeric 3-digit country codes (e.g. "804" Ukraine, "729" Sudan, "376" Israel, "275" Palestine, "104" Myanmar, "887" Yemen, "180" DR Congo, "840" USA, "156" China, "392" Japan, "608" Philippines, "076" Brazil, "356" India, "792" Turkey) in countryIsoNumeric.`;

    // Prefer Flash-Lite first to minimize free-tier quota pressure, falling back gracefully if Search Grounding hits 429
    const { response, modelUsed } = await generateWithRetryAndFallback({
      contents: prompt,
      models: [
        { model: MODEL_FAST_LITE, useSearch: true },
        { model: MODEL_SEARCH_FLASH, thinkingLevel: ThinkingLevel.LOW, useSearch: true },
        { model: MODEL_FAST_LITE, useSearch: false },
      ],
    });

    const groundedSources = extractGroundingSources(response);
    const parsed = extractJsonFromText<{
      executiveBrief?: string;
      crises?: Record<string, unknown>[];
    }>(response.text);
    const rawList = Array.isArray(parsed?.crises) ? parsed.crises : [];

    if (rawList.length === 0) {
      throw new Error('Intelligence synthesis returned no ranked crisis items.');
    }

    const crises = rawList
      .map((item, idx) => normalizeCrisis(item, idx, groundedSources, false))
      .sort((a, b) => b.threatScore - a.threatScore);

    const executiveBrief =
      typeof parsed?.executiveBrief === 'string' && parsed.executiveBrief.trim().length > 12
        ? parsed.executiveBrief.trim()
        : `Tracking ${crises.length} ranked global situations led by ${crises[0].title} (${crises[0].threatScore}/100) alongside ${hazards.length} live USGS and NASA hazard feeds.`;

    cachedCrisesPayload = {
      timestamp: Date.now(),
      crises,
      executiveBrief,
      globalSources: groundedSources,
      modelUsed,
    };
    savePersistedBriefing(cachedCrisesPayload);

    return { ...cachedCrisesPayload, cached: false };
  })();

  inflightIntelPromise = runPromise;
  try {
    return await runPromise;
  } finally {
    inflightIntelPromise = null;
  }
}

async function startServer() {
  const app = express();
  // Trust single reverse-proxy hop (Cloud Run) for accurate client IP rate limiting
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // IP rate limiter for on-demand AI routes: max 5 requests per 24 hours per IP
  const onDemandAiLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error:
        'Daily limit reached (5 on-demand AI verification, scan, or deep fact-check requests per 24 hours per IP). Please try again tomorrow.',
    },
  });

  // Safety rate limiter for the protected cron trigger
  const cronLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 12,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many cron trigger attempts. Try again later.' },
  });

  // 0. Protected Daily Briefing Cron Endpoint (regenerates 24h AI briefing + hazards)
  app.post('/api/cron/daily-briefing', cronLimiter, async (req: Request, res: Response) => {
    const authCheck = verifyCronSecret(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ error: authCheck.error });
      return;
    }

    try {
      const hazards = await fetchFreePublicHazards(true).catch(() => []);
      const intel = await fetchLiveCrisesIntel(true, hazards);
      res.json({
        ok: true,
        updatedAt: new Date(intel.timestamp).toISOString(),
        nextBriefingAt: new Date(intel.timestamp + CRISIS_CACHE_TTL_MS).toISOString(),
        hazardsUpdatedAt: new Date(cachedHazardsPayload?.timestamp ?? Date.now()).toISOString(),
        crisisCount: intel.crises.length,
        hazardCount: hazards.length,
        modelUsed: intel.modelUsed,
      });
    } catch (err) {
      const message = formatGeminiError(err);
      console.warn('[/api/cron/daily-briefing] regeneration failed:', message);
      res.status(isQuotaError(err) ? 429 : 502).json({ error: message });
    }
  });

  // 1. Combined Daily AI Briefing (24h persistent cache) + Free USGS/NASA Hazard Feed (15m refresh)
  app.get('/api/intel/feed', async (_req: Request, res: Response) => {
    const hazards = await fetchFreePublicHazards(false).catch(() => []);
    const hazardsUpdatedAt = new Date(
      cachedHazardsPayload?.timestamp ?? Date.now()
    ).toISOString();

    try {
      const intel = await fetchLiveCrisesIntel(false, hazards);
      const payload: IntelligenceFeedResponse = {
        updatedAt: new Date(intel.timestamp).toISOString(),
        hazardsUpdatedAt,
        nextBriefingAt: new Date(intel.timestamp + CRISIS_CACHE_TTL_MS).toISOString(),
        cached: intel.cached,
        executiveBrief: intel.executiveBrief,
        modelSummary: intel.modelUsed,
        crises: intel.crises,
        hazards,
        globalSources: intel.globalSources,
      };
      res.json(payload);
    } catch (err) {
      const message = formatGeminiError(err);
      console.warn('[/api/intel/feed] AI synthesis notice:', message);
      // Preserve any previously persisted daily briefing alongside the honest aiError notice
      const stale = cachedCrisesPayload;
      const payload: IntelligenceFeedResponse = {
        updatedAt: new Date(stale?.timestamp ?? Date.now()).toISOString(),
        hazardsUpdatedAt,
        nextBriefingAt: stale
          ? new Date(stale.timestamp + CRISIS_CACHE_TTL_MS).toISOString()
          : undefined,
        cached: Boolean(stale),
        executiveBrief:
          stale?.executiveBrief ||
          `Live USGS and NASA hazard telemetry is active (${hazards.length} events, refreshes every 15 min).`,
        modelSummary: stale?.modelUsed || `${MODEL_FAST_LITE} + ${MODEL_SEARCH_FLASH}`,
        crises: stale?.crises ?? [],
        hazards,
        globalSources: stale?.globalSources ?? [],
        aiError: message,
      };
      res.status(200).json(payload);
    }
  });

  // 2. Explicit User-Triggered Deep Multi-Source Fact-Check (rate-limited: 5/24h per IP)
  app.post('/api/intel/deep', onDemandAiLimiter, async (req: Request, res: Response) => {
    const { crisisId, title, region } = req.body as {
      crisisId?: string;
      title?: string;
      region?: string;
    };

    if (!crisisId || !title) {
      res.status(400).json({ error: 'Missing crisisId or title for deep fact-check.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const today = new Date().toISOString().slice(0, 10);
      const deepPrompt = `Today is ${today}. Perform a rigorous, neutral multi-source fact-check on the current situation: "${title}" (${region || 'Global'}).
Use Google Search to cross-check recent credible wire services, UN/humanitarian reports, scientific agencies, and established fact-checking outlets.
Return ONLY valid JSON:
{
  "verifiedFacts": [
    { "statement": "High-precision verified fact with figures or dates where confirmed.", "sourceTitle": "Source Outlet" }
  ],
  "mistruths": [
    {
      "claim": "Specific viral rumor, manipulated media claim, or distortion circulating about this crisis.",
      "verdict": "False" | "Misleading" | "Unverified",
      "debunkNote": "Concise multi-source verification explaining why it is false, misleading, or unconfirmed.",
      "sourceTitle": "Fact-check or Primary Source"
    }
  ]
}
Include 4 verified facts and 3 circulating mistruths.`;

      const { response, modelUsed } = await generateWithRetryAndFallback({
        contents: deepPrompt,
        models: [
          { model: MODEL_SEARCH_FLASH, thinkingLevel: ThinkingLevel.HIGH, useSearch: true },
          { model: MODEL_FAST_LITE, useSearch: true },
          { model: MODEL_FAST_LITE, useSearch: false },
        ],
      });

      const groundedSources = extractGroundingSources(response);
      const parsed = extractJsonFromText<{
        verifiedFacts?: Array<{ statement?: string; sourceTitle?: string }>;
        mistruths?: Array<{
          claim?: string;
          verdict?: string;
          debunkNote?: string;
          sourceTitle?: string;
        }>;
      }>(response.text);

      const verifiedFacts = (parsed.verifiedFacts ?? []).slice(0, 5).map((f, i) => ({
        statement: String(f.statement || ''),
        sourceTitle: String(f.sourceTitle || groundedSources[i]?.source || 'Verified Source'),
        sourceUrl: groundedSources[i % Math.max(1, groundedSources.length)]?.url,
      }));

      const mistruths = (parsed.mistruths ?? []).slice(0, 4).map((m, i) => {
        const v = String(m.verdict || 'Misleading');
        const verdict: 'False' | 'Misleading' | 'Unverified' =
          v === 'False' || v === 'Unverified' ? v : 'Misleading';
        const src = groundedSources[(i + 1) % Math.max(1, groundedSources.length)];
        return {
          claim: String(m.claim || ''),
          verdict,
          debunkNote: String(m.debunkNote || ''),
          sourceTitle: String(m.sourceTitle || src?.source || 'Fact-Check Source'),
          sourceUrl: src?.url,
        };
      });

      const payload: DeepFactCheckResponse = {
        crisisId,
        verifiedFacts,
        mistruths,
        stories: groundedSources.slice(0, 6),
        checkedAt: new Date().toISOString(),
        modelUsed:
          modelUsed === MODEL_SEARCH_FLASH
            ? `${MODEL_SEARCH_FLASH} (Deep Reasoning)`
            : `${modelUsed} (Fast Fallback)`,
      };

      res.json(payload);
    } catch (err) {
      const message = formatGeminiError(err);
      console.warn('[/api/intel/deep] error:', message);
      res.status(isQuotaError(err) ? 429 : 502).json({ error: message });
    }
  });

  // 3. On-Demand Claim Verifier (rate-limited: 5/24h per IP)
  app.post('/api/intel/verify', onDemandAiLimiter, async (req: Request, res: Response) => {
    const claim = String(req.body?.claim ?? '').trim();
    if (claim.length < 6 || claim.length > 600) {
      res.status(400).json({ error: 'Please enter a claim between 6 and 600 characters.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const today = new Date().toISOString().slice(0, 10);
      const verifyPrompt = `Today is ${today}. Fact-check the following claim using live Google Search results in a strictly neutral, evidence-first tone:
"${claim}"

Return ONLY valid JSON:
{
  "verdict": "Verified" | "Misleading" | "Disputed" | "Unsubstantiated",
  "confidenceLabel": "High Confidence" | "Moderate Confidence" | "Developing / Early Reports",
  "summary": "2-sentence clear explanation of what the evidence actually shows.",
  "verifiedFacts": ["Fact 1", "Fact 2", "Fact 3"],
  "misleadingAspects": ["Context or distortion 1", "Context or distortion 2"]
}`;

      const { response, modelUsed } = await generateWithRetryAndFallback({
        contents: verifyPrompt,
        models: [
          { model: MODEL_FAST_LITE, useSearch: true },
          { model: MODEL_SEARCH_FLASH, thinkingLevel: ThinkingLevel.LOW, useSearch: true },
          { model: MODEL_FAST_LITE, useSearch: false },
        ],
      });

      const sources = extractGroundingSources(response);
      const parsed = extractJsonFromText<Record<string, unknown>>(response.text);
      const verdictRaw = String(parsed.verdict || 'Disputed');
      const verdict: ClaimVerificationResponse['verdict'] =
        verdictRaw === 'Verified' ||
        verdictRaw === 'Misleading' ||
        verdictRaw === 'Unsubstantiated'
          ? verdictRaw
          : 'Disputed';

      const payload: ClaimVerificationResponse = {
        claim,
        verdict,
        confidenceLabel: String(parsed.confidenceLabel || 'Moderate Confidence'),
        summary: String(parsed.summary || 'Unable to summarize verification findings.'),
        verifiedFacts: Array.isArray(parsed.verifiedFacts)
          ? parsed.verifiedFacts.map((s) => String(s)).slice(0, 4)
          : [],
        misleadingAspects: Array.isArray(parsed.misleadingAspects)
          ? parsed.misleadingAspects.map((s) => String(s)).slice(0, 4)
          : [],
        sources: sources.slice(0, 6),
        modelUsed,
        checkedAt: new Date().toISOString(),
      };

      res.json(payload);
    } catch (err) {
      const message = formatGeminiError(err);
      console.warn('[/api/intel/verify] error:', message);
      res.status(isQuotaError(err) ? 429 : 502).json({ error: message });
    }
  });

  // 4. Custom Region Scanner (rate-limited: 5/24h per IP)
  app.post('/api/intel/scan', onDemandAiLimiter, async (req: Request, res: Response) => {
    const regionQuery = String(req.body?.region ?? '').trim();
    if (regionQuery.length < 2 || regionQuery.length > 120) {
      res.status(400).json({ error: 'Please enter a valid country, city, or region name.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const today = new Date().toISOString().slice(0, 10);
      const scanPrompt = `Today is ${today}. Using live Google Search results, generate a current real-time risk assessment for the region or country: "${regionQuery}".
Evaluate active armed conflicts, geopolitical flashpoints, natural hazards, major cyberattacks/hacks, and systemic/economic risks. Present key players neutrally.

Return ONLY valid JSON matching this object:
{
  "title": "Concise Regional Risk Title (e.g. Taiwan Strait Maritime Tensions)",
  "category": "conflict" | "disaster" | "cyber" | "existential",
  "region": "Broader Region",
  "country": "Primary Country or Area",
  "countryIsoNumeric": ["158"],
  "coordinates": { "lat": 23.7, "lng": 120.9 },
  "threatScore": 64,
  "trendDelta24h": 1,
  "summary": "Two concise neutral sentences summarizing current risk posture.",
  "scoreDrivers": ["Driver 1", "Driver 2", "Driver 3"],
  "sentimentPolarity": -38,
  "sentimentLabel": "Elevated Tension",
  "trendSeries": [
    { "day": "D-6", "score": 60, "sentiment": -32 },
    { "day": "D-5", "score": 61, "sentiment": -34 },
    { "day": "D-4", "score": 61, "sentiment": -35 },
    { "day": "D-3", "score": 62, "sentiment": -36 },
    { "day": "D-2", "score": 63, "sentiment": -36 },
    { "day": "D-1", "score": 63, "sentiment": -37 },
    { "day": "Today", "score": 64, "sentiment": -38 }
  ],
  "keyPlayers": [
    { "name": "Actor Name", "role": "Role", "affiliation": "Affiliation", "statedStance": "Neutral stance summary." }
  ],
  "verifiedFacts": [
    { "statement": "Verified current fact.", "sourceTitle": "Source Outlet" }
  ],
  "mistruths": [
    { "claim": "Circulating rumor or overstatement.", "verdict": "Misleading", "debunkNote": "Evidence-based clarification." }
  ]
}`;

      const { response } = await generateWithRetryAndFallback({
        contents: scanPrompt,
        models: [
          { model: MODEL_FAST_LITE, useSearch: true },
          { model: MODEL_SEARCH_FLASH, thinkingLevel: ThinkingLevel.LOW, useSearch: true },
          { model: MODEL_FAST_LITE, useSearch: false },
        ],
      });

      const groundedSources = extractGroundingSources(response);
      const parsed = extractJsonFromText<Record<string, unknown>>(response.text);
      const crisis = normalizeCrisis(parsed, 0, groundedSources, true);

      res.json({ crisis });
    } catch (err) {
      const message = formatGeminiError(err);
      console.warn('[/api/intel/scan] error:', message);
      res.status(isQuotaError(err) ? 429 : 502).json({ error: message });
    }
  });

  if (IS_PROD) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian Watch server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Meridian Watch server:', err);
  process.exit(1);
});
