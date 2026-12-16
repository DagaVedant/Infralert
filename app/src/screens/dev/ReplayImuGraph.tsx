import { useEffect, useRef, useState } from 'react';
import type { DetectionMarker } from './detect';

/** A user mark under the trace; hit is null for labels that do not count. */
export type GraphMark = { index: number; hit: boolean | null };

type ReplayImuGraphProps = {
  samples: number[];
  threshold: number;
  markers: DetectionMarker[];
  playhead: number;
  label: string;
  marks?: GraphMark[];
  /** tap on the graph to move the playhead, 0 to 1 */
  onSeek?: (fraction: number) => void;
  width?: number;
  height?: number;
};

const LABEL_Y = 12;
const LABEL_CHAR_W = 7;
const LABEL_MIN_GAP = 8;

function layoutLabelXs(markerXs: number[], shapes: string[], graphWidth: number): number[] {
  const n = markerXs.length;
  if (n === 0) return [];

  const halfWs = shapes.map((s) => (s.length * LABEL_CHAR_W) / 2);
  const xs = markerXs.slice();

  for (let i = 1; i < n; i++) {
    const minCenter = xs[i - 1]! + halfWs[i - 1]! + LABEL_MIN_GAP + halfWs[i]!;
    if (xs[i]! < minCenter) xs[i] = minCenter;
  }

  for (let i = n - 1; i >= 0; i--) {
    const maxRight = graphWidth - halfWs[i]! - 2;
    if (xs[i]! > maxRight) xs[i] = maxRight;
    if (i < n - 1) {
      const maxCenter = xs[i + 1]! - halfWs[i + 1]! - LABEL_MIN_GAP - halfWs[i]!;
      if (xs[i]! > maxCenter) xs[i] = maxCenter;
    }
    const minLeft = halfWs[i]! + 2;
    if (xs[i]! < minLeft) xs[i] = minLeft;
  }

  return xs;
}

const LABEL_BAND = 22;

export function ReplayImuGraph({
  samples,
  threshold,
  markers,
  playhead,
  label,
  marks = [],
  onSeek,
  width: widthProp,
  height: heightProp,
}: ReplayImuGraphProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [measuredWidth, setMeasuredWidth] = useState(340);
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setMeasuredWidth(w);
    });
    ro.observe(el);
    if (el.clientWidth > 0) setMeasuredWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 900px)');
    const sync = () => setDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const width = widthProp ?? measuredWidth;
  const height = heightProp ?? (desktop ? 120 : 88);
  const mid = height / 2;
  const amp = height * 0.36;
  const step = samples.length > 1 ? width / (samples.length - 1) : width;

  const points = samples
    .map((v, i) => {
      const x = i * step;
      // keep the trace below the 12px label band at the top
      const y = Math.max(LABEL_BAND, Math.min(height - 2, mid - v * amp));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const threshY = mid - threshold * amp;
  const playX = Math.max(0, Math.min(width, playhead * width));

  const ordered = markers
    .map((m, i) => ({
      m,
      i,
      x: m.index * step,
      y: Math.max(LABEL_BAND, Math.min(height - 2, mid - (samples[m.index] ?? 0) * amp)),
    }))
    .sort((a, b) => a.x - b.x);

  const labelXs = layoutLabelXs(
    ordered.map((o) => o.x),
    ordered.map((o) => o.m.shape),
    width,
  );

  return (
    <div ref={wrapRef} className="replay-imu-wrap">
      <svg
        className="replay-imu"
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        role="img"
        aria-label={label}
        onClick={onSeek ? (event) => {
          const box = event.currentTarget.getBoundingClientRect();
          if (box.width > 0) onSeek(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)));
        } : undefined}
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
        {marks.map((mark, idx) => {
          const x = mark.index * step;
          const tone = mark.hit === null ? '' : mark.hit ? ' replay-imu__mark--hit' : ' replay-imu__mark--miss';
          return (
            <path
              key={`mark-${idx}`}
              className={`replay-imu__mark${tone}`}
              d={`M${x.toFixed(1)} ${height - 9} l5 8 h-10 z`}
            />
          );
        })}
        {ordered.map((o, idx) => {
          const labelX = labelXs[idx] ?? o.x;
          return (
            <g key={`${o.m.index}-${o.m.shape}-${o.i}`}>
              <line
                className="replay-imu__marker-tick"
                x1={labelX}
                y1={LABEL_Y + 2}
                x2={o.x}
                y2={o.y - 5}
              />
              <circle cx={o.x} cy={o.y} r={5} className="replay-imu__marker" />
              <text
                x={labelX}
                y={LABEL_Y}
                textAnchor="middle"
                className="replay-imu__marker-label"
              >
                {o.m.shape}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
