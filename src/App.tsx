import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Globe2,
  Layers,
  ListOrdered,
  Maximize2,
  Minimize2,
  Moon,
  Radio,
  Search,
  SearchCheck,
  Sun,
} from 'lucide-react';
import type {
  CrisisCategory,
  CrisisRecord,
  DeepFactCheckResponse,
  HazardEvent,
  IntelligenceFeedResponse,
} from './types';
import {
  formatCategoryLabel,
  formatRelativeTime,
  getSeverityStyle,
} from './utils/risk';
import { WorldRiskMap } from './components/WorldRiskMap';
import { GlobalThreatClock } from './components/GlobalThreatClock';
import { CrisisDossierDrawer, type DossierTab } from './components/CrisisDossierDrawer';
import { VerifyAndScanSheet } from './components/VerifyAndScanSheet';
import { HazardsDrawer } from './components/HazardsDrawer';

type CategoryFilter = 'all' | CrisisCategory;
type MobileTab = 'map' | 'rankings';

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('meridian-theme');
      if (saved === 'light') return false;
      if (saved === 'dark') return true;
    } catch {
      // Ignore storage access errors in sandboxed iframes
    }
    return true;
  });

  const [crises, setCrises] = useState<CrisisRecord[]>([]);
  const [hazards, setHazards] = useState<HazardEvent[]>([]);
  const [executiveBrief, setExecutiveBrief] = useState<string>('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [hazardsUpdatedAt, setHazardsUpdatedAt] = useState<string | null>(null);
  const [nextBriefingAt, setNextBriefingAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showHeatmap, setShowHeatmap] = useState<boolean>(true);
  const [showHazards, setShowHazards] = useState<boolean>(true);

  // Mobile defaults to Map view so the interactive map is immediately visible on iPhone
  const [mobileTab, setMobileTab] = useState<MobileTab>('map');
  const [isMapFullscreen, setIsMapFullscreen] = useState<boolean>(false);

  const [selectedCrisisId, setSelectedCrisisId] = useState<string | null>(null);
  const [activeDossierTab, setActiveDossierTab] = useState<DossierTab>('overview');
  const [focusedHazard, setFocusedHazard] = useState<HazardEvent | null>(null);
  const [mapFocusCoords, setMapFocusCoords] = useState<{
    lat: number;
    lng: number;
    seq: number;
  } | null>(null);

  const [isVerifyOpen, setIsVerifyOpen] = useState<boolean>(false);
  const [isHazardsOpen, setIsHazardsOpen] = useState<boolean>(false);

  const [isDeepChecking, setIsDeepChecking] = useState<boolean>(false);
  const [deepCheckError, setDeepCheckError] = useState<string | null>(null);

  // Sync Tailwind v4 dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('meridian-theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  const loadFeed = useCallback(async (silent = false) => {
    if (!silent) {
      setIsLoading(true);
    }
    setFeedError(null);

    try {
      const res = await fetch('/api/intel/feed');
      if (!res.ok) {
        throw new Error(`Feed request failed with HTTP ${res.status}`);
      }
      const data = (await res.json()) as IntelligenceFeedResponse;
      setHazards(data.hazards || []);
      setUpdatedAt(data.updatedAt || new Date().toISOString());
      setHazardsUpdatedAt(data.hazardsUpdatedAt || new Date().toISOString());
      setNextBriefingAt(data.nextBriefingAt || null);
      setExecutiveBrief(data.executiveBrief || '');

      if (data.aiError) {
        setFeedError(data.aiError);
      }

      if (Array.isArray(data.crises) && data.crises.length > 0) {
        setCrises((prev) => {
          const customScans = prev.filter((c) => c.isCustomScan);
          const merged = [...customScans, ...data.crises];
          merged.sort((a, b) => b.threatScore - a.threatScore);
          return merged;
        });
      }
    } catch (err) {
      setFeedError(
        err instanceof Error
          ? err.message
          : 'Unable to reach Meridian Watch intelligence server.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFeed(false);
    // Automatically refresh every 15 minutes for fresh USGS & NASA hazard telemetry
    const interval = window.setInterval(() => {
      loadFeed(true);
    }, 15 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [loadFeed]);

  const filteredCrises = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return crises.filter((c) => {
      if (categoryFilter !== 'all' && c.category !== categoryFilter) return false;
      if (!q) return true;
      const hay = [
        c.title,
        c.region,
        c.country,
        c.summary,
        ...c.keyPlayers.map((p) => `${p.name} ${p.affiliation}`),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [crises, categoryFilter, searchQuery]);

  const selectedCrisis = useMemo(
    () => crises.find((c) => c.id === selectedCrisisId) ?? null,
    [crises, selectedCrisisId]
  );

  const criticalCount = useMemo(
    () => crises.filter((c) => c.threatScore >= 80).length,
    [crises]
  );

  // Unified Global Threat Number out of 100 (Doomsday Clock style composite index)
  const globalThreatScore = useMemo(() => {
    if (crises.length > 0) {
      const sorted = [...crises].sort((a, b) => b.threatScore - a.threatScore);
      const top3 = sorted.slice(0, 3);
      const top3Avg = top3.reduce((acc, c) => acc + c.threatScore, 0) / top3.length;
      const overallAvg =
        sorted.reduce((acc, c) => acc + c.threatScore, 0) / sorted.length;
      const criticalBoost = Math.min(6, criticalCount * 1.5);
      return Math.max(
        1,
        Math.min(99, Math.round(top3Avg * 0.65 + overallAvg * 0.35 + criticalBoost))
      );
    }
    if (hazards.length > 0) {
      const topHazards = hazards.slice(0, 5);
      const avg =
        topHazards.reduce((acc, h) => acc + h.severityScore, 0) / topHazards.length;
      return Math.max(20, Math.min(85, Math.round(avg)));
    }
    return 50;
  }, [crises, hazards, criticalCount]);

  const globalSeverity = getSeverityStyle(globalThreatScore);

  const handleSelectCrisis = (crisis: CrisisRecord) => {
    setSelectedCrisisId(crisis.id);
    setFocusedHazard(null);
    setDeepCheckError(null);
  };

  const handleShowCrisisOnMap = (crisis: CrisisRecord) => {
    setMobileTab('map');
    setSelectedCrisisId(null);
    setFocusedHazard(null);
    setMapFocusCoords({
      lat: crisis.coordinates.lat,
      lng: crisis.coordinates.lng,
      seq: Date.now(),
    });
  };

  const handleLocateHazard = (hazard: HazardEvent) => {
    setShowHazards(true);
    setSelectedCrisisId(null);
    setFocusedHazard(hazard);
    setMobileTab('map');
  };

  const handleRegionScanned = (scannedCrisis: CrisisRecord) => {
    setCrises((prev) => {
      const next = [scannedCrisis, ...prev];
      next.sort((a, b) => b.threatScore - a.threatScore);
      return next;
    });
    setCategoryFilter('all');
    setSearchQuery('');
    setMobileTab('map');
    setSelectedCrisisId(scannedCrisis.id);
    setActiveDossierTab('overview');
    setFocusedHazard(null);
  };

  const handleRunDeepFactCheck = async (crisis: CrisisRecord) => {
    setIsDeepChecking(true);
    setDeepCheckError(null);
    try {
      const res = await fetch('/api/intel/deep', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          crisisId: crisis.id,
          title: crisis.title,
          region: crisis.region,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Deep multi-source fact-check failed.');
      }
      const deep = data as DeepFactCheckResponse;
      setCrises((prev) =>
        prev.map((item) =>
          item.id === crisis.id
            ? {
                ...item,
                verifiedFacts:
                  deep.verifiedFacts.length > 0 ? deep.verifiedFacts : item.verifiedFacts,
                mistruths:
                  deep.mistruths.length > 0 ? deep.mistruths : item.mistruths,
                stories:
                  deep.stories.length > 0
                    ? [
                        ...deep.stories,
                        ...item.stories.filter(
                          (s) => !deep.stories.some((d) => d.url === s.url)
                        ),
                      ].slice(0, 7)
                    : item.stories,
                deepCheckedAt: deep.checkedAt,
                deepCheckModel: deep.modelUsed,
              }
            : item
        )
      );
    } catch (err) {
      setDeepCheckError(
        err instanceof Error ? err.message : 'Unable to complete deep fact-check.'
      );
    } finally {
      setIsDeepChecking(false);
    }
  };

  return (
    <div className="h-[100dvh] flex flex-col bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Compact Top Bar: 3-Zone Desktop Contract & Clean iPhone Header */}
      <header className="h-13 lg:h-14 shrink-0 px-4 lg:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-center justify-between gap-4 lg:gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setIsVerifyOpen(false);
            setIsHazardsOpen(false);
            setIsMapFullscreen(false);
          }}
          className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          Meridian Watch
        </a>

        {/* Zone 2 (Desktop): Concise single-line navigation links */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => {
              setIsVerifyOpen(false);
              setIsHazardsOpen(false);
            }}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              !isVerifyOpen && !isHazardsOpen
                ? 'text-slate-900 dark:text-white underline underline-offset-8 decoration-2 decoration-blue-600 dark:decoration-blue-400'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Global Map
          </button>
          <button
            type="button"
            onClick={() => {
              setIsHazardsOpen(false);
              setIsVerifyOpen(true);
            }}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              isVerifyOpen
                ? 'text-slate-900 dark:text-white underline underline-offset-8 decoration-2 decoration-blue-600 dark:decoration-blue-400'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Verify & Scan
          </button>
          <button
            type="button"
            onClick={() => {
              setIsVerifyOpen(false);
              setIsHazardsOpen(true);
            }}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              isHazardsOpen
                ? 'text-slate-900 dark:text-white underline underline-offset-8 decoration-2 decoration-blue-600 dark:decoration-blue-400'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Live Hazards
          </button>
        </nav>

        {/* Zone 3: Daily Briefing last-updated timestamp badge */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileTab('rankings')}
            className="lg:hidden inline-flex items-center gap-1 text-xs font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200 px-1.5 py-1"
            aria-label={`Global Threat Index ${globalThreatScore} out of 100`}
          >
            <span className={globalSeverity.textClass}>{globalThreatScore}</span>
            <span className="text-slate-400">/100</span>
          </button>

          <div
            className="inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 tabular-nums"
            title={
              updatedAt
                ? `Daily Briefing generated ${new Date(updatedAt).toLocaleString()}${
                    nextBriefingAt
                      ? ` · Next scheduled briefing ${new Date(nextBriefingAt).toLocaleString()}`
                      : ''
                  }`
                : 'Daily Briefing updates once every 24 hours'
            }
          >
            <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <span className="font-medium text-slate-900 dark:text-slate-100">
              <span className="hidden sm:inline">Daily Briefing</span>
              <span className="sm:hidden">Briefing</span>
            </span>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
              {isLoading
                ? 'Loading…'
                : updatedAt
                  ? formatRelativeTime(updatedAt)
                  : '24h cycle'}
            </span>
          </div>
        </div>
      </header>

      {/* Main Workspace: Mobile switches cleanly between full-height Map & Rankings; Desktop renders 2-pane split */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden pb-16 lg:pb-0">
        {/* LEFT PANE (Desktop) / RANKINGS TAB (Mobile): Global Threat Clock + Ranked Threat Leaderboard */}
        <section
          className={`${
            mobileTab === 'rankings' ? 'flex' : 'hidden lg:flex'
          } w-full lg:w-[390px] xl:w-[410px] shrink-0 h-full flex-col lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden`}
          aria-label="Global threat index and ranked crises"
        >
          {/* Doomsday-Style Global Threat Clock + Controls */}
          <div className="px-4 pt-3.5 pb-3 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
            <GlobalThreatClock
              score={globalThreatScore}
              criticalCount={criticalCount}
              totalCrises={crises.length}
              hazardCount={hazards.length}
            />

            {executiveBrief && (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-1 border-t border-slate-100 dark:border-slate-800/80">
                {executiveBrief}
              </p>
            )}

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by crisis, region, or player..."
                aria-label="Filter ranked crises"
                className="w-full min-h-[40px] lg:min-h-[34px] pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/35"
              />
            </div>

            {/* Category Filter Segmented Control */}
            <div className="grid grid-cols-5 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'conflict', label: 'Conflicts' },
                  { id: 'disaster', label: 'Disasters' },
                  { id: 'cyber', label: 'Cyber' },
                  { id: 'existential', label: 'Existential' },
                ] as const
              ).map((cat) => {
                const active = categoryFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`min-h-[36px] lg:min-h-[30px] px-1.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap truncate ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Ranked Leaderboard List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-200/80 dark:divide-slate-800/80">
            {feedError && (
              <div className="m-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3.5 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    {feedError}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => loadFeed(false)}
                  className="min-h-[36px] text-xs font-medium text-amber-900 dark:text-amber-200 underline hover:opacity-80"
                >
                  Retry briefing load
                </button>
              </div>
            )}

            {isLoading ? (
              Array.from({ length: 7 }).map((_, i) => (
                <div key={`skel-${i}`} className="px-4 py-3.5 animate-pulse space-y-2">
                  <div className="flex items-center justify-between gap-4">
                    <div className="h-3 w-36 bg-slate-200 dark:bg-slate-800 rounded" />
                    <div className="h-5 w-10 bg-slate-200 dark:bg-slate-800 rounded" />
                  </div>
                  <div className="h-4 w-4/5 bg-slate-200 dark:bg-slate-800 rounded" />
                  <div className="h-2.5 w-2/3 bg-slate-100 dark:bg-slate-800/70 rounded" />
                </div>
              ))
            ) : filteredCrises.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-2.5">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No matching crises in this view
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Adjust your category filter, inspect live USGS & NASA hazards on the map, or scan a custom region.
                </p>
                {(categoryFilter !== 'all' || searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter('all');
                      setSearchQuery('');
                    }}
                    className="mt-1 min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              filteredCrises.map((crisis, index) => {
                const sev = getSeverityStyle(crisis.threatScore);
                const isSelected = crisis.id === selectedCrisisId;
                const delta =
                  crisis.trendDelta24h > 0
                    ? `+${crisis.trendDelta24h}`
                    : crisis.trendDelta24h < 0
                      ? `${crisis.trendDelta24h}`
                      : '0';

                return (
                  <button
                    key={crisis.id}
                    type="button"
                    onClick={() => handleSelectCrisis(crisis)}
                    className={`w-full min-h-[68px] text-left px-4 py-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                      isSelected
                        ? 'bg-slate-100 dark:bg-slate-800/75'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/35'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 mr-1.5">
                            #{index + 1}
                          </span>
                          <span>{crisis.region}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{formatCategoryLabel(crisis.category)}</span>
                          {crisis.isCustomScan && (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span className="text-blue-600 dark:text-blue-400">Scanned</span>
                            </>
                          )}
                        </p>
                        <h2 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {crisis.title}
                        </h2>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                          {crisis.sentimentLabel} · 24h {delta} · {crisis.verifiedFacts.length} facts ·{' '}
                          {crisis.mistruths.length} mistruths
                        </p>
                      </div>

                      <div className="text-right shrink-0 pl-2">
                        <p
                          className={`text-lg font-mono font-semibold leading-none tabular-nums ${sev.textClass}`}
                        >
                          {crisis.threatScore}
                        </p>
                        <p className={`mt-1 text-[10px] font-semibold ${sev.textClass}`}>
                          {crisis.severityLabel}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* CENTER MAIN CANVAS (Desktop) / MAP TAB (Mobile) / FULL-SCREEN OVERLAY */}
        <section
          className={`${
            isMapFullscreen
              ? 'fixed inset-0 z-40 flex'
              : mobileTab === 'map'
                ? 'flex flex-1 min-w-0 h-full'
                : 'hidden lg:flex lg:flex-1 lg:min-w-0 lg:h-full'
          } relative flex-col overflow-hidden bg-slate-100 dark:bg-[#090F1D]`}
        >
          {/* Compact Map Toolbar (Layer Toggles + Theme Toggle + Full-Screen Button) */}
          <div className="shrink-0 px-3 lg:px-5 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-center justify-between gap-2 overflow-x-auto">
            <div className="hidden xl:flex items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {crises.length} Ranked Situations
              </span>
              <span aria-hidden="true">·</span>
              <span>{hazards.length} USGS, NASA & CISA Feeds (15m live)</span>
              {hazardsUpdatedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Synced {formatRelativeTime(hazardsUpdatedAt)}</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto w-full xl:w-auto justify-between xl:justify-end">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowHeatmap((v) => !v)}
                  className={`min-h-[38px] lg:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    showHeatmap
                      ? 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Heatmap
                </button>

                <button
                  type="button"
                  onClick={() => setShowHazards((v) => !v)}
                  className={`min-h-[38px] lg:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    showHazards
                      ? 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" />
                  Hazards
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsDark((d) => !d)}
                  className="min-h-[38px] lg:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                >
                  {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsMapFullscreen((f) => !f)}
                  className="min-h-[38px] lg:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  aria-label={isMapFullscreen ? 'Exit full screen map' : 'Open full screen map'}
                >
                  {isMapFullscreen ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5" />
                      Exit Full
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5" />
                      Full Screen
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Mobile inline quota/feed alert banner on map tab if AI feed errored */}
          {feedError && !isMapFullscreen && (
            <div className="lg:hidden px-3 py-2 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900/60 flex items-center justify-between gap-2 text-[11px] text-amber-900 dark:text-amber-200">
              <span className="truncate">
                AI crisis feed rate-limited — USGS & NASA map pins active.
              </span>
              <button
                type="button"
                onClick={() => loadFeed(false)}
                className="font-semibold underline shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* Interactive SVG World Risk Map */}
          <div className="relative flex-1 min-h-0">
            <WorldRiskMap
              crises={filteredCrises}
              hazards={hazards}
              globalThreatScore={globalThreatScore}
              criticalCount={criticalCount}
              selectedCrisisId={selectedCrisisId}
              focusedHazard={focusedHazard}
              focusCoords={mapFocusCoords}
              showHeatmap={showHeatmap}
              showHazards={showHazards}
              isDark={isDark}
              isFullscreen={isMapFullscreen}
              onToggleFullscreen={() => setIsMapFullscreen((f) => !f)}
              onSelectCrisis={handleSelectCrisis}
              onSelectHazard={(hz) => {
                setFocusedHazard(hz);
                if (hz) setSelectedCrisisId(null);
              }}
            />

            {/* Slide-Over 3-Tab Crisis Dossier Drawer (Desktop right panel; Mobile bottom sheet) */}
            <CrisisDossierDrawer
              crisis={selectedCrisis}
              hazards={hazards}
              activeTab={activeDossierTab}
              onChangeTab={setActiveDossierTab}
              onClose={() => setSelectedCrisisId(null)}
              onShowOnMap={handleShowCrisisOnMap}
              onRunDeepFactCheck={handleRunDeepFactCheck}
              isDeepChecking={isDeepChecking}
              deepCheckError={deepCheckError}
              onLocateHazard={handleLocateHazard}
            />
          </div>
        </section>
      </main>

      {/* Mobile Fixed Bottom Thumb Navigation Bar (Hidden on Desktop & Fullscreen Map) */}
      {!isMapFullscreen && (
        <nav
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 items-center px-1 pb-[env(safe-area-inset-bottom)]"
          aria-label="Mobile workspace navigation"
        >
          <button
            type="button"
            onClick={() => {
              setIsVerifyOpen(false);
              setIsHazardsOpen(false);
              setMobileTab('map');
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              mobileTab === 'map' && !isVerifyOpen && !isHazardsOpen
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Globe2 className="w-5 h-5" />
            <span>Map</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsVerifyOpen(false);
              setIsHazardsOpen(false);
              setMobileTab('rankings');
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              mobileTab === 'rankings' && !isVerifyOpen && !isHazardsOpen
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <ListOrdered className="w-5 h-5" />
            <span>Rankings</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsHazardsOpen(false);
              setIsVerifyOpen(true);
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              isVerifyOpen
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <SearchCheck className="w-5 h-5" />
            <span>Verify</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsVerifyOpen(false);
              setIsHazardsOpen(true);
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              isHazardsOpen
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Radio className="w-5 h-5" />
            <span>Hazards</span>
          </button>
        </nav>
      )}

      {/* Render Dossier on Mobile even when opened from the Rankings tab */}
      {mobileTab === 'rankings' && !isMapFullscreen && selectedCrisis && (
        <div className="lg:hidden">
          <CrisisDossierDrawer
            crisis={selectedCrisis}
            hazards={hazards}
            activeTab={activeDossierTab}
            onChangeTab={setActiveDossierTab}
            onClose={() => setSelectedCrisisId(null)}
            onShowOnMap={handleShowCrisisOnMap}
            onRunDeepFactCheck={handleRunDeepFactCheck}
            isDeepChecking={isDeepChecking}
            deepCheckError={deepCheckError}
            onLocateHazard={handleLocateHazard}
          />
        </div>
      )}

      {/* On-Demand Claim Verifier & Custom Region Scanner Sheet */}
      <VerifyAndScanSheet
        isOpen={isVerifyOpen}
        onClose={() => setIsVerifyOpen(false)}
        onRegionScanned={handleRegionScanned}
      />

      {/* Live USGS & NASA Hazard Telemetry Drawer */}
      <HazardsDrawer
        isOpen={isHazardsOpen}
        hazards={hazards}
        onClose={() => setIsHazardsOpen(false)}
        onLocateHazard={handleLocateHazard}
      />
    </div>
  );
}
