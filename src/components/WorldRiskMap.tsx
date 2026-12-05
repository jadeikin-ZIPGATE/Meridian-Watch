import React, { useEffect, useMemo, useRef, useState } from 'react';
import { geoGraticule10, geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import worldAtlas from 'world-atlas/countries-110m.json';
import {
  ExternalLink,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import type { CrisisRecord, HazardEvent } from '../types';
import { formatCategoryLabel, formatRelativeTime, getSeverityStyle } from '../utils/risk';
import { GlobalThreatClock } from './GlobalThreatClock';

interface WorldRiskMapProps {
  crises: CrisisRecord[];
  hazards: HazardEvent[];
  globalThreatScore: number;
  criticalCount: number;
  selectedCrisisId: string | null;
  focusedHazard: HazardEvent | null;
  focusCoords?: { lat: number; lng: number; seq: number } | null;
  showHeatmap: boolean;
  showHazards: boolean;
  isDark: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onSelectCrisis: (crisis: CrisisRecord) => void;
  onSelectHazard: (hazard: HazardEvent | null) => void;
}

interface CountryFeature {
  type: 'Feature';
  id?: string | number;
  properties: { name?: string } | null;
  geometry: any;
}

const MAP_WIDTH = 980;
const MAP_HEIGHT = 510;

export function WorldRiskMap({
  crises,
  hazards,
  globalThreatScore,
  criticalCount,
  selectedCrisisId,
  focusedHazard,
  focusCoords,
  showHeatmap,
  showHazards,
  isDark,
  isFullscreen,
  onToggleFullscreen,
  onSelectCrisis,
  onSelectHazard,
}: WorldRiskMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  // Multi-pointer tracking for native iPhone pinch-to-zoom and single-finger pan
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const [hoveredInfo, setHoveredInfo] = useState<{
    x: number;
    y: number;
    title: string;
    subtitle: string;
    score?: number;
  } | null>(null);

  const { countries, pathGenerator, projection, graticulePath } = useMemo(() => {
    const topo = worldAtlas as unknown as Topology<{
      countries: GeometryCollection<{ name?: string }>;
    }>;
    const fc = feature(topo, topo.objects.countries) as unknown as {
      features: CountryFeature[];
    };
    const proj = geoNaturalEarth1()
      .scale(186)
      .translate([MAP_WIDTH / 2, MAP_HEIGHT / 2 + 16]);
    const gen = geoPath().projection(proj);
    const grat = gen(geoGraticule10()) || '';
    return {
      countries: fc.features,
      pathGenerator: gen,
      projection: proj,
      graticulePath: grat,
    };
  }, []);

  const countryRiskMap = useMemo(() => {
    const map = new Map<string, CrisisRecord>();
    for (const c of crises) {
      for (const iso of c.countryIsoNumeric) {
        const key = iso.padStart(3, '0');
        const existing = map.get(key);
        if (!existing || c.threatScore > existing.threatScore) {
          map.set(key, c);
        }
      }
    }
    return map;
  }, [crises]);

  // Smoothly focus map when a crisis, hazard, or explicit map target is selected
  useEffect(() => {
    const targetCoords = focusedHazard
      ? focusedHazard.coordinates
      : selectedCrisisId
        ? crises.find((c) => c.id === selectedCrisisId)?.coordinates
        : focusCoords
          ? { lat: focusCoords.lat, lng: focusCoords.lng }
          : undefined;

    if (!targetCoords) return;
    const projected = projection([targetCoords.lng, targetCoords.lat]);
    if (!projected) return;

    const targetZoom = Math.max(zoom, 1.9);
    const clampedZoom = Math.min(targetZoom, 3.2);
    const desktopOffset = window.innerWidth >= 1024 && selectedCrisisId ? -110 : 0;
    const nextPanX = MAP_WIDTH / 2 - projected[0] * clampedZoom + desktopOffset;
    const nextPanY = MAP_HEIGHT / 2 - projected[1] * clampedZoom;

    setZoom(clampedZoom);
    setPan({ x: nextPanX, y: nextPanY });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCrisisId, focusedHazard?.id, focusCoords?.seq]);

  // Exit fullscreen with Escape key
  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !selectedCrisisId) {
        onToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen, selectedCrisisId, onToggleFullscreen]);

  const applyZoom = (nextRaw: number) => {
    setZoom((prev) => {
      const next = Math.max(1, Math.min(5.5, Number(nextRaw.toFixed(2))));
      if (next === 1) {
        setPan({ x: 0, y: 0 });
      } else {
        const ratio = next / prev;
        setPan((p) => ({
          x: MAP_WIDTH / 2 - (MAP_WIDTH / 2 - p.x) * ratio,
          y: MAP_HEIGHT / 2 - (MAP_HEIGHT / 2 - p.y) * ratio,
        }));
      }
      return next;
    });
  };

  const handleZoomBy = (factor: number) => {
    applyZoom(zoom * factor);
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).closest('[data-pin="true"]')) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // iOS Safari may throw InvalidStateError for synthetic or released pointers
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = { dist: Math.max(10, dist), zoom };
      dragStartRef.current = null;
      setDragging(true);
    } else if (pointersRef.current.size === 1) {
      setDragging(true);
      pinchStartRef.current = null;
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const scaleFactor = dist / pinchStartRef.current.dist;
      applyZoom(pinchStartRef.current.zoom * scaleFactor);
      return;
    }

    if (dragging && dragStartRef.current && pointersRef.current.size === 1) {
      const rect = containerRef.current?.getBoundingClientRect();
      const scaleX = rect ? MAP_WIDTH / rect.width : 1;
      const scaleY = rect ? MAP_HEIGHT / rect.height : 1;
      const dx = (e.clientX - dragStartRef.current.x) * scaleX;
      const dy = (e.clientY - dragStartRef.current.y) * scaleY;
      setPan({
        x: dragStartRef.current.panX + dx,
        y: dragStartRef.current.panY + dy,
      });
    }
  };

  const handlePointerUp = (e?: React.PointerEvent<SVGSVGElement>) => {
    if (e) {
      pointersRef.current.delete(e.pointerId);
    } else {
      pointersRef.current.clear();
    }
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      setDragging(false);
      dragStartRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    handleZoomBy(e.deltaY < 0 ? 1.18 : 0.85);
  };

  const updateTooltip = (
    e: React.MouseEvent,
    title: string,
    subtitle: string,
    score?: number
  ) => {
    // Avoid sticky hover tooltips on touch pointers
    if (window.matchMedia('(pointer: coarse)').matches) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setHoveredInfo({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      title,
      subtitle,
      score,
    });
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full overflow-hidden bg-slate-100/80 dark:bg-[#090F1D] select-none"
    >
      <svg
        viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
        className={`w-full h-full touch-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          handlePointerUp();
          setHoveredInfo(null);
        }}
        onWheel={handleWheel}
        role="region"
        aria-label="Interactive global crisis and natural hazard risk map"
      >
        <g
          transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}
          style={{
            transition: dragging ? 'none' : 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          {/* Cartographic graticule */}
          <path
            d={graticulePath}
            fill="none"
            stroke={isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.07)'}
            strokeWidth={0.6 / zoom}
          />

          {/* Countries choropleth layer */}
          {countries.map((geo, idx) => {
            const isoKey =
              geo.id !== undefined ? String(geo.id).padStart(3, '0') : `c-${idx}`;
            const matchedCrisis = countryRiskMap.get(isoKey);
            const isSelectedCountry =
              matchedCrisis && matchedCrisis.id === selectedCrisisId;
            const d = pathGenerator(geo) || '';
            const countryName = geo.properties?.name || 'Region';

            let fill = isDark ? '#162033' : '#E2E8F0';
            if (showHeatmap && matchedCrisis) {
              const sev = getSeverityStyle(matchedCrisis.threatScore);
              fill = isDark ? sev.mapFillDark : sev.mapFillLight;
            }

            return (
              <path
                key={isoKey}
                d={d}
                fill={fill}
                stroke={
                  isSelectedCountry
                    ? isDark
                      ? '#F8FAFC'
                      : '#0F172A'
                    : isDark
                      ? '#26354F'
                      : '#CBD5E1'
                }
                strokeWidth={(isSelectedCountry ? 1.2 : 0.55) / zoom}
                className={
                  matchedCrisis
                    ? 'cursor-pointer transition-opacity hover:opacity-90'
                    : 'transition-opacity'
                }
                onClick={() => {
                  if (matchedCrisis) {
                    onSelectHazard(null);
                    onSelectCrisis(matchedCrisis);
                  }
                }}
                onMouseMove={(e) => {
                  if (matchedCrisis) {
                    updateTooltip(
                      e,
                      `${countryName} — ${matchedCrisis.title}`,
                      `${formatCategoryLabel(matchedCrisis.category)} · ${matchedCrisis.severityLabel}`,
                      matchedCrisis.threatScore
                    );
                  } else {
                    updateTooltip(e, countryName, 'No active ranked crisis alert');
                  }
                }}
                onMouseLeave={() => setHoveredInfo(null)}
              />
            );
          })}

          {/* Free USGS & NASA EONET natural hazard telemetry pins (geo-located events only) */}
          {showHazards &&
            hazards
              .filter((hz) => !hz.isCyberAdvisory)
              .map((hz) => {
              const coords = projection([hz.coordinates.lng, hz.coordinates.lat]);
              if (!coords) return null;
              const isFocused = focusedHazard?.id === hz.id;
              const size = (isFocused ? 7.5 : 5) / zoom;
              const fill = hz.source === 'USGS' ? '#F59E0B' : '#0EA5E9';

              return (
                <g
                  key={hz.id}
                  data-pin="true"
                  transform={`translate(${coords[0]}, ${coords[1]})`}
                  className="cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectHazard(hz);
                  }}
                  onMouseMove={(e) =>
                    updateTooltip(
                      e,
                      hz.title,
                      `${hz.source} · ${hz.hazardType} · ${hz.magnitudeLabel}`
                    )
                  }
                  onMouseLeave={() => setHoveredInfo(null)}
                >
                  {/* Generous invisible touch target */}
                  <circle r={14 / zoom} fill="transparent" />
                  <polygon
                    points={`0,${-size} ${size},0 0,${size} ${-size},0`}
                    fill={fill}
                    stroke={isDark ? '#0B1120' : '#FFFFFF'}
                    strokeWidth={1.1 / zoom}
                    opacity={isFocused ? 1 : 0.9}
                  />
                </g>
              );
            })}

          {/* Ranked global crisis score pins */}
          {crises.map((crisis) => {
            const coords = projection([
              crisis.coordinates.lng,
              crisis.coordinates.lat,
            ]);
            if (!coords) return null;
            const sev = getSeverityStyle(crisis.threatScore);
            const isSelected = crisis.id === selectedCrisisId;
            const radius = (isSelected ? 14.5 : 11.5) / zoom;

            return (
              <g
                key={crisis.id}
                data-pin="true"
                transform={`translate(${coords[0]}, ${coords[1]})`}
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectHazard(null);
                  onSelectCrisis(crisis);
                }}
                onMouseMove={(e) =>
                  updateTooltip(
                    e,
                    crisis.title,
                    `${crisis.region} · ${formatCategoryLabel(crisis.category)} · ${crisis.severityLabel}`,
                    crisis.threatScore
                  )
                }
                onMouseLeave={() => setHoveredInfo(null)}
              >
                {/* Generous invisible touch target for thumb ergonomics */}
                <circle r={20 / zoom} fill="transparent" />
                <circle
                  r={radius * (isSelected ? 1.7 : 1.45)}
                  fill={sev.hex}
                  fillOpacity={isSelected ? 0.28 : 0.17}
                />
                <circle
                  r={radius}
                  fill={sev.hex}
                  stroke={
                    isSelected
                      ? isDark
                        ? '#FFFFFF'
                        : '#0F172A'
                      : isDark
                        ? '#0B1120'
                        : '#FFFFFF'
                  }
                  strokeWidth={(isSelected ? 2.2 : 1.4) / zoom}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#FFFFFF"
                  fontSize={9 / zoom}
                  fontWeight={600}
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {crisis.threatScore}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {/* Compact Global Threat Dial floating in top-left on mobile & fullscreen */}
      {!focusedHazard && (
        <div className={`absolute top-3 left-3 z-10 ${isFullscreen ? 'block' : 'lg:hidden'}`}>
          <GlobalThreatClock
            score={globalThreatScore}
            criticalCount={criticalCount}
            totalCrises={crises.length}
            hazardCount={hazards.length}
            compact
          />
        </div>
      )}

      {/* Desktop hover tooltip */}
      {hoveredInfo && (
        <div
          className="pointer-events-none absolute z-20 max-w-[270px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3 py-2 shadow-sm backdrop-blur-sm"
          style={{
            left: Math.min(
              hoveredInfo.x + 14,
              (containerRef.current?.clientWidth || 600) - 285
            ),
            top: Math.max(12, hoveredInfo.y - 54),
          }}
        >
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
              {hoveredInfo.title}
            </p>
            {hoveredInfo.score !== undefined && (
              <span
                className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${
                  getSeverityStyle(hoveredInfo.score).textClass
                }`}
              >
                {hoveredInfo.score}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {hoveredInfo.subtitle}
          </p>
        </div>
      )}

      {/* Standalone USGS / NASA Hazard Detail Card */}
      {focusedHazard && (
        <div className="absolute top-3 left-3 right-16 sm:right-auto z-20 sm:w-[310px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 p-3.5 shadow-md backdrop-blur-md">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {focusedHazard.source} · {focusedHazard.hazardType} ·{' '}
                {formatRelativeTime(focusedHazard.timestamp)}
              </p>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
                {focusedHazard.title}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => onSelectHazard(null)}
              className="min-h-[36px] min-w-[36px] -mr-1.5 -mt-1.5 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
              aria-label="Close hazard details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="mt-2 text-xs font-mono text-slate-700 dark:text-slate-300 tabular-nums">
            {focusedHazard.magnitudeLabel} · {focusedHazard.coordinates.lat.toFixed(2)}°,{' '}
            {focusedHazard.coordinates.lng.toFixed(2)}°
          </p>
          <a
            href={focusedHazard.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            Open official {focusedHazard.source} bulletin
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      )}

      {/* Compact Risk Legend (bottom left, cleanly responsive on iPhone) */}
      <div className="absolute bottom-3 left-3 right-3 sm:right-auto z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 backdrop-blur-md">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
          80–100 Critical
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-600" />
          60–79 Severe
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
          40–59 Elevated
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
          0–39 Guarded
        </span>
        {showHazards && (
          <span className="inline-flex items-center gap-1.5 sm:border-l sm:border-slate-200 sm:dark:border-slate-700 sm:pl-3 text-slate-500 dark:text-slate-400">
            <span className="w-2 h-2 rotate-45 bg-amber-500 inline-block" />
            USGS
            <span className="w-2 h-2 rotate-45 bg-sky-500 inline-block ml-1" />
            NASA
          </span>
        )}
      </div>

      {/* Map Controls: Full Screen + Zoom In / Out / Reset (44px touch targets) */}
      <div className="absolute top-3 right-3 z-10 flex flex-col border border-slate-200 dark:border-slate-800 rounded-xl bg-white/95 dark:bg-slate-900/95 overflow-hidden backdrop-blur-md shadow-xs">
        <button
          type="button"
          onClick={onToggleFullscreen}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label={isFullscreen ? 'Exit full screen map' : 'View map full screen'}
          title={isFullscreen ? 'Exit full screen' : 'Full screen map'}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => handleZoomBy(1.35)}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center border-t border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label="Zoom in map"
          title="Zoom in"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => handleZoomBy(0.74)}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center border-t border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label="Zoom out map"
          title="Zoom out"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleResetView}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center border-t border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label="Reset map view"
          title="Reset view"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
