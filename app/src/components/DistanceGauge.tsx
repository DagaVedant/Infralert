import { strings } from '../strings';

type DistanceGaugeProps = {
  metres: number;
  animate?: boolean;
};

/** Semicircle 0..200 m. Needle at 0 m is right (0 deg from left baseline via 180 arc). */
export function DistanceGauge({ metres, animate = true }: DistanceGaugeProps) {
  const clamped = Math.max(0, Math.min(200, metres));
  // Arc left(200) -> top(100) -> right(0). Angle from left baseline: 0 at 200m, 180 at 0m.
  const angle = ((200 - clamped) / 200) * 180;

  return (
    <svg
      className="distance-gauge"
      viewBox="0 0 220 150"
      role="img"
      aria-label={strings.drive.distanceGauge(Math.round(clamped))}
    >
      <path
        d="M 28 106 A 82 82 0 0 1 192 106"
        fill="none"
        stroke="var(--line)"
        strokeWidth={6}
        strokeLinecap="round"
      />
      <g stroke="var(--on-sign)" strokeWidth={2}>
        <line x1={36} y1={106} x2={20} y2={106} />
        <line x1={57.7} y1={53.7} x2={46.4} y2={42.4} />
        <line x1={110} y1={32} x2={110} y2={16} />
        <line x1={162.3} y1={53.7} x2={173.6} y2={42.4} />
        <line x1={184} y1={106} x2={200} y2={106} />
      </g>
      <g fill="var(--on-sign)" fontSize={12} fontFamily="Overpass, sans-serif" textAnchor="middle">
        <text x={18} y={124}>
          200
        </text>
        <text x={110} y={12}>
          100
        </text>
        <text x={202} y={124}>
          0
        </text>
      </g>
      <g
        className="distance-gauge__needle"
        style={{
          transform: `rotate(${angle}deg)`,
          transition: animate ? undefined : 'none',
        }}
      >
        <line
          x1={110}
          y1={106}
          x2={28}
          y2={106}
          stroke="var(--warn)"
          strokeWidth={3}
          strokeLinecap="round"
        />
        <circle cx={110} cy={106} r={6} fill="var(--warn)" />
        <circle cx={110} cy={106} r={2.5} fill="var(--sign)" />
      </g>
    </svg>
  );
}
