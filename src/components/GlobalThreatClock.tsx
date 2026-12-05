import { getSeverityStyle } from '../utils/risk';

interface GlobalThreatClockProps {
  score: number;
  criticalCount: number;
  totalCrises: number;
  hazardCount: number;
  compact?: boolean;
}

/**
 * Computes a realistic "minutes to midnight" analog alongside the 0-100 score
 * so users immediately grasp the global threat posture like a Doomsday Clock.
 */
function formatClockAnalog(score: number): string {
  const clamped = Math.max(0, Math.min(100, score));
  // 100 -> 30 seconds to midnight, 80 -> ~2.5 min, 60 -> ~6 min, 40 -> ~11 min, 0 -> 20 min
  const secondsToMidnight = Math.max(
    30,
    Math.round(Math.pow((100 - clamped) / 100, 1.45) * 1200 + 30)
  );
  if (secondsToMidnight < 120) {
    return `${secondsToMidnight} sec to midnight`;
  }
  const mins = (secondsToMidnight / 60).toFixed(1).replace(/\.0$/, '');
  return `${mins} min to midnight`;
}

export function GlobalThreatClock({
  score,
  criticalCount,
  totalCrises,
  hazardCount,
  compact = false,
}: GlobalThreatClockProps) {
  const sev = getSeverityStyle(score);
  const clockAnalog = formatClockAnalog(score);

  // Semicircle arc geometry (180 deg)
  const radius = compact ? 22 : 42;
  const strokeWidth = compact ? 4.5 : 6.5;
  const cx = radius + strokeWidth;
  const cy = radius + strokeWidth;
  const halfCircumference = Math.PI * radius;
  const dashOffset = halfCircumference * (1 - Math.max(0, Math.min(100, score)) / 100);

  // Needle angle: -180deg (left, 0) to 0deg (right, 100)
  const angleRad = Math.PI - (Math.max(0, Math.min(100, score)) / 100) * Math.PI;
  const needleLen = radius - (compact ? 4 : 7);
  const nx = cx + needleLen * Math.cos(angleRad);
  const ny = cy - needleLen * Math.sin(angleRad);

  if (compact) {
    return (
      <div className="inline-flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-3 py-1.5 backdrop-blur-md shadow-xs">
        <svg
          width={(radius + strokeWidth) * 2}
          height={radius + strokeWidth + 4}
          viewBox={`0 0 ${(radius + strokeWidth) * 2} ${radius + strokeWidth + 4}`}
          aria-hidden="true"
          className="shrink-0"
        >
          <path
            d={`M ${strokeWidth} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
            fill="none"
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          <path
            d={`M ${strokeWidth} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
            fill="none"
            stroke={sev.hex}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={halfCircumference}
            strokeDashoffset={dashOffset}
          />
          <line
            x1={cx}
            y1={cy}
            x2={nx}
            y2={ny}
            stroke={sev.hex}
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <circle cx={cx} cy={cy} r={2.2} fill={sev.hex} />
        </svg>
        <div className="leading-tight">
          <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
            Global Threat Index
          </p>
          <p className="text-xs font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            <span className={sev.textClass}>{score}</span>
            <span className="text-slate-400 dark:text-slate-500">/100</span>
            <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
            <span className={`font-sans font-semibold ${sev.textClass}`}>{sev.label}</span>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-4 py-1">
      <div className="min-w-0 space-y-1">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Global Threat Index
        </p>
        <div className="flex items-baseline gap-2">
          <span
            className={`text-3xl font-mono font-semibold leading-none tabular-nums ${sev.textClass}`}
          >
            {score}
          </span>
          <span className="text-xs font-mono text-slate-400 dark:text-slate-500">/ 100</span>
          <span className={`text-xs font-semibold ${sev.textClass}`}>{sev.label}</span>
        </div>
        <p className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
          {clockAnalog}
        </p>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          {criticalCount} critical · {totalCrises} tracked · {hazardCount} live hazards
        </p>
      </div>

      {/* Semicircular Doomsday-Style Gauge */}
      <div className="shrink-0 flex flex-col items-center">
        <svg
          width={(radius + strokeWidth) * 2}
          height={radius + strokeWidth + 6}
          viewBox={`0 0 ${(radius + strokeWidth) * 2} ${radius + strokeWidth + 6}`}
          role="img"
          aria-label={`Global threat index ${score} out of 100, ${sev.label} posture, ${clockAnalog}`}
        >
          {/* Background track */}
          <path
            d={`M ${strokeWidth} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
            fill="none"
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          {/* Tick marks at 0, 25, 50, 75, 100 */}
          {[0, 25, 50, 75, 100].map((tick) => {
            const rad = Math.PI - (tick / 100) * Math.PI;
            const inner = radius - 10;
            const outer = radius - 5;
            return (
              <line
                key={tick}
                x1={cx + inner * Math.cos(rad)}
                y1={cy - inner * Math.sin(rad)}
                x2={cx + outer * Math.cos(rad)}
                y2={cy - outer * Math.sin(rad)}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth="1.2"
              />
            );
          })}
          {/* Active threat arc */}
          <path
            d={`M ${strokeWidth} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
            fill="none"
            stroke={sev.hex}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={halfCircumference}
            strokeDashoffset={dashOffset}
          />
          {/* Dial needle */}
          <line
            x1={cx}
            y1={cy}
            x2={nx}
            y2={ny}
            stroke={sev.hex}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          <circle
            cx={cx}
            cy={cy}
            r={3.5}
            fill={sev.hex}
            className="stroke-white dark:stroke-slate-900"
            strokeWidth="1.5"
          />
        </svg>
        <div className="w-full flex items-center justify-between text-[10px] font-mono text-slate-400 dark:text-slate-500 px-0.5 tabular-nums">
          <span>0</span>
          <span>50</span>
          <span>100</span>
        </div>
      </div>
    </div>
  );
}
