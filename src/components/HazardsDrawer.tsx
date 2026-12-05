import { useEffect, useState } from 'react';
import { ExternalLink, MapPin, X } from 'lucide-react';
import type { HazardEvent } from '../types';
import { formatRelativeTime } from '../utils/risk';

interface HazardsDrawerProps {
  isOpen: boolean;
  hazards: HazardEvent[];
  onClose: () => void;
  onLocateHazard: (hazard: HazardEvent) => void;
}

type TelemetryFilter = 'ALL' | 'USGS' | 'NASA EONET' | 'CISA KEV';

export function HazardsDrawer({
  isOpen,
  hazards,
  onClose,
  onLocateHazard,
}: HazardsDrawerProps) {
  const [sourceFilter, setSourceFilter] = useState<TelemetryFilter>('ALL');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filtered = hazards.filter((h) =>
    sourceFilter === 'ALL' ? true : h.source === sourceFilter
  );

  const sourceColor = (source: HazardEvent['source']) => {
    switch (source) {
      case 'USGS':
        return 'font-semibold text-amber-600 dark:text-amber-400';
      case 'NASA EONET':
        return 'font-semibold text-sky-600 dark:text-sky-400';
      case 'CISA KEV':
        return 'font-semibold text-teal-600 dark:text-teal-400';
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-start justify-end bg-slate-950/50 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="h-full w-full sm:w-[550px] bg-white dark:bg-[#111827] border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Live USGS, NASA EONET, and CISA KEV telemetry feeds"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Live Hazard & Cyber Feeds
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              USGS Earthquakes · NASA EONET · CISA KEV Exploits · Free 15m feeds
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close live telemetry panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'USGS', label: 'USGS' },
                { id: 'NASA EONET', label: 'NASA' },
                { id: 'CISA KEV', label: 'CISA Cyber' },
              ] as const
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => setSourceFilter(src.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sourceFilter === src.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {filtered.length} active
          </span>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-2">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No live telemetry events match the selected source filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((hz) => (
                <div
                  key={hz.id}
                  className="py-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      <span className={sourceColor(hz.source)}>{hz.source}</span>
                      <span className="mx-1.5">·</span>
                      <span
                        className={
                          hz.ransomwareLinked
                            ? 'font-semibold text-red-600 dark:text-red-400'
                            : ''
                        }
                      >
                        {hz.hazardType}
                      </span>
                      <span className="mx-1.5">·</span>
                      <span className="font-mono tabular-nums">
                        {formatRelativeTime(hz.timestamp)}
                      </span>
                    </p>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
                      {hz.title}
                    </p>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {hz.isCyberAdvisory
                        ? hz.magnitudeLabel
                        : `${hz.magnitudeLabel} · ${hz.coordinates.lat.toFixed(2)}°, ${hz.coordinates.lng.toFixed(2)}°`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 pt-1">
                    {!hz.isCyberAdvisory && (
                      <button
                        type="button"
                        onClick={() => {
                          onLocateHazard(hz);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        Locate
                      </button>
                    )}
                    <a
                      href={hz.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      aria-label={`Open official ${hz.source} advisory`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
