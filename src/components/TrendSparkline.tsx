import { useState } from 'react';
import type { TrendPoint } from '../types';
import { getSeverityStyle } from '../utils/risk';

interface TrendSparklineProps {
  series: TrendPoint[];
  threatScore: number;
  sentimentPolarity: number;
  sentimentLabel: string;
}

export function TrendSparkline({
  series,
  threatScore,
  sentimentPolarity,
  sentimentLabel,
}: TrendSparklineProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const points = series.length >= 2 ? series : [
    { day: 'D-6', score: threatScore, sentiment: sentimentPolarity },
    { day: 'Today', score: threatScore, sentiment: sentimentPolarity },
  ];

  const width = 440;
  const height = 108;
  const padX = 16;
  const padY = 14;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const scores = points.map((p) => p.score);
  const minScore = Math.max(0, Math.min(...scores) - 8);
  const maxScore = Math.min(100, Math.max(...scores) + 6);
  const scoreRange = Math.max(10, maxScore - minScore);

  const xAt = (i: number) =>
    padX + (i / Math.max(1, points.length - 1)) * plotW;

  const yScoreAt = (val: number) =>
    padY + plotH - ((val - minScore) / scoreRange) * plotH;

  // Sentiment stress normalized (-100..+100 -> lower bar height when stabilizing, taller when extreme alarm)
  const stressAt = (sent: number) => Math.max(0.08, Math.min(1, (100 - sent) / 200));

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yScoreAt(pt.score).toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${xAt(points.length - 1).toFixed(1)} ${(padY + plotH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padY + plotH).toFixed(1)} Z`;

  const sev = getSeverityStyle(threatScore);
  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];

  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            7-Day Escalation & Sentiment Stress
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              {activePoint.day}
            </span>
            <span className="mx-1.5 text-slate-400">·</span>
            <span>Threat {activePoint.score}/100</span>
            <span className="mx-1.5 text-slate-400">·</span>
            <span>
              Sentiment {activePoint.sentiment > 0 ? `+${activePoint.sentiment}` : activePoint.sentiment}
            </span>
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
            {sentimentLabel}
          </p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            Polarity {sentimentPolarity > 0 ? `+${sentimentPolarity}` : sentimentPolarity}
          </p>
        </div>
      </div>

      <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-slate-900/60 p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-[108px] overflow-visible"
          role="img"
          aria-label="7-day threat score and sentiment stress sparkline"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="meridianSparkGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={sev.hex} stopOpacity="0.22" />
              <stop offset="100%" stopColor={sev.hex} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal reference lines */}
          <line
            x1={padX}
            y1={padY}
            x2={width - padX}
            y2={padY}
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            y1={padY + plotH / 2}
            x2={width - padX}
            y2={padY + plotH / 2}
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          {/* Sentiment stress vertical micro-bars along baseline */}
          {points.map((pt, i) => {
            const barH = stressAt(pt.sentiment) * (plotH * 0.42);
            const cx = xAt(i);
            const isHovered = hoverIdx === i;
            return (
              <rect
                key={`bar-${pt.day}-${i}`}
                x={cx - 5}
                y={padY + plotH - barH}
                width={10}
                height={barH}
                rx={1.5}
                className={
                  isHovered
                    ? 'fill-slate-400/50 dark:fill-slate-500/55 transition-opacity'
                    : 'fill-slate-300/45 dark:fill-slate-700/55'
                }
              />
            );
          })}

          {/* Threat Score area + line */}
          <path d={areaPath} fill="url(#meridianSparkGrad)" />
          <path
            d={linePath}
            fill="none"
            stroke={sev.hex}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Interactive points and hit strips */}
          {points.map((pt, i) => {
            const cx = xAt(i);
            const cy = yScoreAt(pt.score);
            const isHovered = hoverIdx === i || (hoverIdx === null && i === points.length - 1);
            return (
              <g key={`pt-${pt.day}-${i}`}>
                {isHovered && (
                  <line
                    x1={cx}
                    y1={padY}
                    x2={cx}
                    y2={padY + plotH}
                    className="stroke-slate-400/50 dark:stroke-slate-500/50"
                    strokeWidth="1"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 4 : 2.5}
                  fill={sev.hex}
                  className="stroke-white dark:stroke-slate-900"
                  strokeWidth={isHovered ? 2 : 1}
                />
                <rect
                  x={cx - plotW / (points.length * 2)}
                  y={0}
                  width={plotW / points.length}
                  height={height}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(i)}
                />
              </g>
            );
          })}
        </svg>

        <div className="flex items-center justify-between px-3 pt-1 text-[11px] font-mono text-slate-400 dark:text-slate-500 tabular-nums">
          <span>{points[0]?.day}</span>
          <span>Line: Threat Score · Bars: Sentiment Stress</span>
          <span>{points[points.length - 1]?.day}</span>
        </div>
      </div>
    </div>
  );
}
