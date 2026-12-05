export type CrisisCategory = 'conflict' | 'disaster' | 'cyber' | 'existential';

export type SeverityLabel = 'Critical' | 'Severe' | 'Elevated' | 'Guarded';

export interface GroundedSource {
  title: string;
  url: string;
  source?: string;
  publishedHint?: string;
}

export interface KeyPlayer {
  name: string;
  role: string;
  affiliation: string;
  statedStance: string;
}

export interface VerifiedFact {
  statement: string;
  sourceTitle: string;
  sourceUrl?: string;
}

export interface CirculatingMistruth {
  claim: string;
  verdict: 'False' | 'Misleading' | 'Unverified';
  debunkNote: string;
  sourceTitle?: string;
  sourceUrl?: string;
}

export interface TrendPoint {
  day: string;
  score: number;
  sentiment: number; // -100 (extreme alarm) to +100 (stabilizing)
}

export interface CrisisRecord {
  id: string;
  title: string;
  category: CrisisCategory;
  region: string;
  country: string;
  countryIsoNumeric: string[];
  coordinates: {
    lat: number;
    lng: number;
  };
  threatScore: number; // 0 to 100 unified index
  severityLabel: SeverityLabel;
  trendDelta24h: number;
  summary: string;
  scoreDrivers: string[]; // 3 concise reasons explaining the 0-100 score
  sentimentPolarity: number; // -100 to +100
  sentimentLabel: string;
  trendSeries: TrendPoint[];
  keyPlayers: KeyPlayer[];
  verifiedFacts: VerifiedFact[];
  mistruths: CirculatingMistruth[];
  stories: GroundedSource[];
  isCustomScan?: boolean;
  deepCheckedAt?: string;
  deepCheckModel?: string;
}

export interface HazardEvent {
  id: string;
  source: 'USGS' | 'NASA EONET' | 'CISA KEV';
  title: string;
  hazardType: string;
  magnitudeLabel: string;
  severityScore: number; // 0 to 100 normalized for map sizing/coloring
  coordinates: {
    lat: number;
    lng: number;
  };
  timestamp: string;
  url: string;
  isCyberAdvisory?: boolean;
  cveId?: string;
  ransomwareLinked?: boolean;
}

export interface IntelligenceFeedResponse {
  updatedAt: string;
  hazardsUpdatedAt?: string;
  nextBriefingAt?: string;
  cached: boolean;
  executiveBrief: string;
  modelSummary: string;
  crises: CrisisRecord[];
  hazards: HazardEvent[];
  globalSources: GroundedSource[];
  aiError?: string;
}

export interface ClaimVerificationResponse {
  claim: string;
  verdict: 'Verified' | 'Misleading' | 'Disputed' | 'Unsubstantiated';
  confidenceLabel: string;
  summary: string;
  verifiedFacts: string[];
  misleadingAspects: string[];
  sources: GroundedSource[];
  modelUsed: string;
  checkedAt: string;
}

export interface DeepFactCheckResponse {
  crisisId: string;
  verifiedFacts: VerifiedFact[];
  mistruths: CirculatingMistruth[];
  stories: GroundedSource[];
  checkedAt: string;
  modelUsed: string;
}
