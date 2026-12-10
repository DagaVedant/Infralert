import type { DetectionMarker } from './detect';

type ReplayImuGraphProps = {
  samples: number[];
  threshold: number;
  markers: DetectionMarker[];
  playhead: number;
  label: string;
  width?: number;
  height?: number;
};

export function ReplayImuGraph({
  samples,
  threshold,
  markers,
  playhead,
  label,
  width = 340,
  height = 88,
}: ReplayImuGraphProps) {
  const mid = height / 2;
  const amp = height * 0.36;
  const step = samples.length > 1 ? width / (samples.length - 1) : width;

  const points = samples
    .map((v, i) => {
      const x = i * step;
      const y = mid - v * amp;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const threshY = mid - threshold * amp;
  const playX = Math.max(0, Math.min(width, playhead * width));

  return (
    <svg
      className="replay-imu"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
    >
      <line
        className="replay-imu__threshold"
        x1={0}
        y1={threshY}
        x2={width}
        y2={threshY}
      />
      <line
        className="replay-imu__threshold"
        x1={0}
        y1={mid + threshold * amp}
        x2={width}
        y2={mid + threshold * amp}
      />
      <polyline className="replay-imu__line" points={points} />
      <line className="replay-imu__playhead" x1={playX} y1={0} x2={playX} y2={height} />
      {markers.map((m, i) => {
        const x = m.index * step;
        const y = mid - (samples[m.index] ?? 0) * amp;
        const placeAbove = y >= mid || i % 2 === 0;
        const labelY = placeAbove
          ? Math.max(12, y - 16)
          : Math.min(height - 4, y + 18);
        const labelX = Math.min(width - 4, Math.max(4, x + 8));
        return (
          <g key={`${m.index}-${m.shape}`}>
            <circle cx={x} cy={y} r={5} className="replay-imu__marker" />
            <text x={labelX} y={labelY} className="replay-imu__marker-label">
              {m.shape}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
