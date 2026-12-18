import { strings } from '../strings';

type TraceProps = {
  samples: number[];
  threshold?: number;
  width?: number;
  height?: number;
  label?: string;
};

export function Trace({
  samples,
  threshold,
  width = 340,
  height = 72,
  label = strings.app.imuTrace,
}: TraceProps) {
  const mid = height / 2;
  const amp = height * 0.38;
  const step = samples.length > 1 ? width / (samples.length - 1) : width;

  const points = samples
    .map((v, i) => {
      const x = i * step;
      const y = mid - v * amp;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const threshY =
    threshold === undefined ? null : mid - threshold * amp;

  return (
    <svg
      className="trace"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
    >
      {threshY !== null ? (
        <line
          className="trace__threshold"
          x1={0}
          y1={threshY}
          x2={width}
          y2={threshY}
        />
      ) : (
        <line className="trace__threshold" x1={0} y1={mid} x2={width} y2={mid} />
      )}
      <polyline className="trace__line" points={points} />
    </svg>
  );
}
