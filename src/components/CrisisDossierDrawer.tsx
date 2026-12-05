import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MapPin,
  SearchCheck,
  X,
} from 'lucide-react';
import type { CrisisRecord, HazardEvent } from '../types';
import {
  formatCategoryLabel,
  formatRelativeTime,
  getSeverityStyle,
  haversineKm,
} from '../utils/risk';
import { TrendSparkline } from './TrendSparkline';

export type DossierTab = 'overview' | 'facts' | 'feed';

interface CrisisDossierDrawerProps {
  crisis: CrisisRecord | null;
  hazards: HazardEvent[];
  activeTab: DossierTab;
  onChangeTab: (tab: DossierTab) => void;
  onClose: () => void;
  onShowOnMap?: (crisis: CrisisRecord) => void;
  onRunDeepFactCheck: (crisis: CrisisRecord) => Promise<void>;
  isDeepChecking: boolean;
  deepCheckError: string | null;
  onLocateHazard: (hazard: HazardEvent) => void;
}

export function CrisisDossierDrawer({
  crisis,
  hazards,
  activeTab,
  onChangeTab,
  onClose,
  onShowOnMap,
  onRunDeepFactCheck,
  isDeepChecking,
  deepCheckError,
  onLocateHazard,
}: CrisisDossierDrawerProps) {
  const [hazardScope, setHazardScope] = useState<'nearby' | 'all'>('nearby');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (crisis) {
      window.addEventListener('keydown', onKeyDown);
    }
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [crisis, onClose]);

  const rankedHazards = useMemo(() => {
    if (!crisis) return [];
    const isCyber = crisis.category === 'cyber';
    if (isCyber && hazardScope === 'nearby') {
      const cisaOnly = hazards
        .filter((h) => h.isCyberAdvisory)
        .map((hazard) => ({ hazard, distanceKm: null as number | null }));
      if (cisaOnly.length > 0) return cisaOnly.slice(0, 10);
    }

    const withDist = hazards
      .filter((h) => (hazardScope === 'nearby' ? !h.isCyberAdvisory : true))
      .map((h) => ({
        hazard: h,
        distanceKm: h.isCyberAdvisory
          ? null
          : Math.round(haversineKm(crisis.coordinates, h.coordinates)),
      }));

    if (hazardScope === 'nearby') {
      withDist.sort((a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999));
      const regional = withDist.filter((item) => (item.distanceKm ?? 99999) <= 2500);
      return regional.length > 0 ? regional.slice(0, 8) : withDist.slice(0, 6);
    }
    return withDist.slice(0, 14);
  }, [crisis, hazards, hazardScope]);

  if (!crisis) return null;

  const sev = getSeverityStyle(crisis.threatScore);
  const deltaText =
    crisis.trendDelta24h > 0
      ? `+${crisis.trendDelta24h} (24h)`
      : crisis.trendDelta24h < 0
        ? `${crisis.trendDelta24h} (24h)`
        : 'Steady (24h)';

  return (
    <>
      {/* Dimmed mobile backdrop for bottom sheet */}
      <div
        className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] lg:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className="fixed inset-x-0 bottom-0 z-50 h-[86dvh] rounded-t-3xl lg:rounded-none lg:absolute lg:inset-x-auto lg:top-0 lg:right-0 lg:bottom-0 lg:h-full lg:w-[530px] flex flex-col border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-2xl lg:shadow-xl transition-transform duration-200"
        aria-label={`Crisis dossier for ${crisis.title}`}
      >
        {/* Mobile drag handle affordance */}
        <div className="lg:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Dossier Header */}
        <div className="px-5 sm:px-6 pt-3 lg:pt-5 pb-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                <span>{crisis.region}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>{formatCategoryLabel(crisis.category)}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{deltaText}</span>
              </p>
              <h2 className="mt-1 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-snug">
                {crisis.title}
              </h2>
            </div>

            <div className="flex items-center gap-1 shrink-0 -mr-2 -mt-1">
              {onShowOnMap && (
                <button
                  type="button"
                  onClick={() => onShowOnMap(crisis)}
                  className="lg:hidden min-h-[44px] px-2.5 inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Map
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Close dossier"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Unified 0-100 Threat Score Bar */}
          <div className="mt-3 flex items-center justify-between gap-4">
            <div className="flex items-baseline gap-2.5">
              <span className={`text-3xl font-mono font-semibold tabular-nums ${sev.textClass}`}>
                {crisis.threatScore}
              </span>
              <span className="text-xs font-mono text-slate-400 dark:text-slate-500">/ 100</span>
              <span className={`text-xs font-semibold ${sev.textClass}`}>
                {crisis.severityLabel} Risk
              </span>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {crisis.coordinates.lat.toFixed(1)}°, {crisis.coordinates.lng.toFixed(1)}°
            </span>
          </div>

          <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full ${sev.barClass}`}
              style={{ width: `${crisis.threatScore}%` }}
            />
          </div>

          {/* 3-Tab Segmented Navigation */}
          <div
            className="mt-4 grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800"
            role="tablist"
          >
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'facts', label: 'Facts & Myths' },
                { id: 'feed', label: 'Live Feed' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeTab(tab.id)}
                  className={`min-h-[38px] px-2 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap truncate transition-colors ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
        {/* TAB 1: OVERVIEW & SCORE */}
        {activeTab === 'overview' && (
          <>
            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Situation Brief
              </h3>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {crisis.summary}
              </p>
            </section>

            {/* 3-Bullet Score Drivers */}
            <section className="space-y-2.5 pt-5 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Why it scored {crisis.threatScore}/100
              </h3>
              <ol className="space-y-2.5">
                {crisis.scoreDrivers.slice(0, 3).map((driver, idx) => (
                  <li
                    key={`driver-${idx}`}
                    className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed"
                  >
                    <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums pt-0.5 shrink-0">
                      0{idx + 1}.
                    </span>
                    <span>{driver}</span>
                  </li>
                ))}
              </ol>
            </section>

            {/* Combined Sentiment + Escalation Trend Sparkline */}
            <section className="pt-5 border-t border-slate-200 dark:border-slate-800">
              <TrendSparkline
                series={crisis.trendSeries}
                threatScore={crisis.threatScore}
                sentimentPolarity={crisis.sentimentPolarity}
                sentimentLabel={crisis.sentimentLabel}
              />
            </section>

            {/* Neutral Key Players */}
            <section className="space-y-3 pt-5 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Key Players & Stated Stances
                </h3>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Neutral institutional summary
                </span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                {crisis.keyPlayers.map((player, idx) => (
                  <div key={`${player.name}-${idx}`} className="py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {player.name}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {player.role} · {player.affiliation}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {player.statedStance}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {/* TAB 2: FACTS VS. MISTRUTHS */}
        {activeTab === 'facts' && (
          <>
            {/* Explicit Deep Multi-Source Fact-Check Action */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Multi-Source Fact Verification
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {crisis.deepCheckedAt
                    ? `Deep verified ${formatRelativeTime(crisis.deepCheckedAt)} · ${crisis.deepCheckModel || 'Deep Reasoning'}`
                    : 'Trigger deep search-grounded reasoning on demand to save tokens.'}
                </p>
              </div>
              <button
                type="button"
                disabled={isDeepChecking}
                onClick={() => onRunDeepFactCheck(crisis)}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {isDeepChecking ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Cross-checking...
                  </>
                ) : (
                  <>
                    <SearchCheck className="w-3.5 h-3.5" />
                    Run Deep Fact-Check
                  </>
                )}
              </button>
            </div>

            {deepCheckError && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                {deepCheckError}
              </div>
            )}

            {/* Side-by-side Verified Facts vs. Circulating Mistruths */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Verified Facts Column */}
              <div className="space-y-3">
                <div className="flex items-center gap-1.5 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Verified Facts ({crisis.verifiedFacts.length})
                  </h3>
                </div>
                <ul className="space-y-4">
                  {crisis.verifiedFacts.map((fact, idx) => (
                    <li
                      key={`fact-${idx}`}
                      className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed space-y-1"
                    >
                      <p>{fact.statement}</p>
                      {fact.sourceUrl ? (
                        <a
                          href={fact.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {fact.sourceTitle}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          Source: {fact.sourceTitle}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Circulating Mistruths Column */}
              <div className="space-y-3">
                <div className="flex items-center gap-1.5 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Mistruths & Claims ({crisis.mistruths.length})
                  </h3>
                </div>
                <ul className="space-y-4">
                  {crisis.mistruths.map((item, idx) => (
                    <li
                      key={`mistruth-${idx}`}
                      className="text-xs leading-relaxed space-y-1.5 pb-3 border-b border-slate-100 dark:border-slate-800/70 last:border-b-0"
                    >
                      <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                        {item.verdict}
                      </p>
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        “{item.claim}”
                      </p>
                      <p className="text-slate-600 dark:text-slate-300">
                        {item.debunkNote}
                      </p>
                      {item.sourceUrl && (
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {item.sourceTitle || 'Verification source'}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </>
        )}

        {/* TAB 3: LIVE FEED (GROUNDED STORIES + FREE USGS/NASA TELEMETRY) */}
        {activeTab === 'feed' && (
          <>
            {/* Grounded News Reporting */}
            <section className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Grounded Reporting & Primary Links
                </h3>
                <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                  {crisis.stories.length} sources
                </span>
              </div>
              {crisis.stories.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Run a deep fact-check or refresh live intelligence to pull additional grounded reporting links for this crisis.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                  {crisis.stories.map((story, idx) => (
                    <a
                      key={`${story.url}-${idx}`}
                      href={story.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex items-start justify-between gap-3 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 -mx-2 px-2 rounded transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 leading-snug">
                          {story.title}
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                          {story.source || 'External report'}
                          {story.publishedHint ? ` · ${story.publishedHint}` : ''}
                        </p>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 mt-1 shrink-0" />
                    </a>
                  ))}
                </div>
              )}
            </section>

            {/* Free Public USGS, NASA EONET & CISA KEV Telemetry */}
            <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {crisis.category === 'cyber'
                      ? 'Free Live CISA KEV & Public Telemetry'
                      : 'Free Live USGS, NASA & CISA Telemetry'}
                  </h3>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                    Direct public JSON feeds (15m) · 0 AI tokens
                  </p>
                </div>
                <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setHazardScope('nearby')}
                    className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap ${
                      hazardScope === 'nearby'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {crisis.category === 'cyber' ? 'CISA Cyber' : 'Nearest'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setHazardScope('all')}
                    className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap ${
                      hazardScope === 'all'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    All Feeds
                  </button>
                </div>
              </div>

              {rankedHazards.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No live public telemetry items available right now.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                  {rankedHazards.map(({ hazard, distanceKm }) => (
                    <div
                      key={hazard.id}
                      className="py-2.5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {hazard.source}
                          </span>
                          <span className="mx-1.5">·</span>
                          <span
                            className={
                              hazard.ransomwareLinked
                                ? 'font-semibold text-red-600 dark:text-red-400'
                                : ''
                            }
                          >
                            {hazard.hazardType}
                          </span>
                          {distanceKm !== null && (
                            <>
                              <span className="mx-1.5">·</span>
                              <span className="font-mono">{distanceKm.toLocaleString()} km away</span>
                            </>
                          )}
                        </p>
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
                          {hazard.title}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {hazard.magnitudeLabel} · {formatRelativeTime(hazard.timestamp)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 pt-1">
                        {!hazard.isCyberAdvisory && (
                          <button
                            type="button"
                            onClick={() => onLocateHazard(hazard)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            title="Locate on map"
                            aria-label={`Locate ${hazard.title} on map`}
                          >
                            <MapPin className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <a
                          href={hazard.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          title="Open official bulletin"
                          aria-label={`Open ${hazard.source} source`}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </aside>
    </>
  );
}
