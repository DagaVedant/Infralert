import { formatNumber } from '../lib/format';

type ArcGaugeProps = {
  value: number;
  label: string;
  explanation: string;
};

export function ArcGauge({ value, label, explanation }: ArcGaugeProps) {
  const clamped = Math.max(0, Math.min(1, value));
  const offset = 100 - clamped * 100;
  const num = formatNumber(clamped, 2);

  return (
    <div className="arc-gauge">
      <svg viewBox="0 0 72 44" width={68} role="img" aria-label={`${label} ${num} of 1`}>
        <path
          d="M 8 40 A 28 28 0 0 1 64 40"
          fill="none"
          stroke="var(--line)"
          strokeWidth={7}
          strokeLinecap="round"
        />
        <path
          d="M 8 40 A 28 28 0 0 1 64 40"
          pathLength={100}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={7}
          strokeLinecap="round"
          strokeDasharray={100}
          strokeDashoffset={offset}
        />
      </svg>
      <div>
        <span className="arc-gauge__name">
          {label} <span className="arc-gauge__num">{num}</span>
        </span>
        <p className="arc-gauge__expl">{explanation}</p>
      </div>
    </div>
  );
}
