// Small, dependency-free SVG charts in the calm palette.
import { formatPaiseCompact } from '../lib/money';

export interface DonutSlice {
  value: number;
  color: string;
  label: string;
}

/** Ring chart. Values are paise; only ratios matter. */
export function Donut({ slices, size = 132, thickness = 16, center }: { slices: DonutSlice[]; size?: number; thickness?: number; center?: React.ReactNode }) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const gap = slices.length > 1 ? 3 : 0;
  let offset = 0;
  return (
    <div className="donut" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Category split">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--sage-100)" strokeWidth={thickness} />
        {total > 0 &&
          slices.map((s) => {
            const len = (s.value / total) * c;
            const el = (
              <circle
                key={s.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth={thickness}
                strokeLinecap="butt"
                strokeDasharray={`${Math.max(len - gap, 0.01)} ${c}`}
                strokeDashoffset={-offset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              >
                <title>{s.label}</title>
              </circle>
            );
            offset += len;
            return el;
          })}
      </svg>
      {center && <div className="donut-center">{center}</div>}
    </div>
  );
}

/** Daily bars for the current month. Highlights today. */
export function DailyBars({ days, height = 96 }: { days: { date: string; amount: number }[]; height?: number }) {
  const max = Math.max(1, ...days.map((d) => d.amount));
  const avg = days.length ? days.reduce((s, d) => s + d.amount, 0) / days.length : 0;
  const w = 100 / Math.max(days.length, 1);
  return (
    <div className="bars">
      <svg width="100%" height={height} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" role="img" aria-label="Daily spending">
        {avg > 0 && (
          <line x1="0" x2="100" y1={height - (avg / max) * (height - 6)} y2={height - (avg / max) * (height - 6)} stroke="var(--sage-300)" strokeDasharray="1.5 1.5" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
        )}
        {days.map((d, i) => {
          const h = d.amount > 0 ? Math.max(3, (d.amount / max) * (height - 6)) : 2;
          const last = i === days.length - 1;
          return (
            <rect
              key={d.date}
              x={i * w + w * 0.18}
              y={height - h}
              width={w * 0.64}
              height={h}
              rx={Math.min(1.2, w * 0.3)}
              fill={last ? 'var(--green)' : d.amount > 0 ? 'var(--sage-300)' : 'var(--sage-100)'}
            >
              <title>{`${d.date}: ${formatPaiseCompact(d.amount)}`}</title>
            </rect>
          );
        })}
      </svg>
    </div>
  );
}

export function ProgressBar({ percent, pace }: { percent: number; pace?: number }) {
  const clamped = Math.min(percent, 100);
  const tone = percent >= 100 ? 'var(--red)' : pace !== undefined && percent > pace + 10 ? 'var(--amber)' : 'var(--green)';
  return (
    <div className="progress" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} role="progressbar">
      <div className="progress-fill" style={{ width: `${clamped}%`, background: tone }} />
      {pace !== undefined && pace > 0 && pace < 100 && <div className="progress-pace" style={{ left: `${pace}%` }} />}
    </div>
  );
}
