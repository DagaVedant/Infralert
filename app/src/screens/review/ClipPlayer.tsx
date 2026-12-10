import { useEffect, useRef } from 'react';
import { Icon } from '../../components/Icon';
import { Trace } from '../../components/Trace';
import type { EventShape } from '../../data/types';
import { formatDuration } from '../../lib/format';
import { strings } from '../../strings';

type ClipPlayerProps = {
  samples: number[];
  shape: EventShape;
  photoLabel?: string | null;
  detectionBox?: { x: number; y: number; w: number; h: number } | null;
  durationS: number;
  timeS: number;
  playing: boolean;
  onTogglePlay: () => void;
  onSeek: (timeS: number) => void;
};

function shapeLabel(shape: EventShape): string {
  if (shape === 'pothole') return strings.tripReview.shapePothole;
  if (shape === 'bump') return strings.tripReview.shapeBump;
  return strings.tripReview.shapeSpike;
}

export function ClipPlayer({
  samples,
  shape,
  photoLabel,
  detectionBox,
  durationS,
  timeS,
  playing,
  onTogglePlay,
  onSeek,
}: ClipPlayerProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef(timeS);
  const playingRef = useRef(playing);
  const onSeekRef = useRef(onSeek);
  const onToggleRef = useRef(onTogglePlay);
  timeRef.current = timeS;
  playingRef.current = playing;
  onSeekRef.current = onSeek;
  onToggleRef.current = onTogglePlay;

  const progress = durationS > 0 ? Math.min(1, Math.max(0, timeS / durationS)) : 0;
  const box = detectionBox ?? { x: 188, y: 88, w: 58, h: 44 };
  const label = photoLabel ?? (shape === 'pothole' ? 'pothole 0.82' : shape);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (!playingRef.current) return;
      const dt = (now - last) / 1000;
      last = now;
      const next = timeRef.current + dt;
      if (next >= durationS) {
        onSeekRef.current(durationS);
        if (playingRef.current) onToggleRef.current();
        return;
      }
      onSeekRef.current(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, durationS]);

  const seekFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onSeek(pct * durationS);
  };

  return (
    <div className="review-player-card">
      <div className="review-player" role="group" aria-label={strings.tripReview.playerLabel}>
        <svg
          className="review-player__scene"
          viewBox="0 0 330 140"
          role="img"
          aria-label={`Video frame of a road scene with a detection box labelled ${label}`}
        >
          <rect width="330" height="60" fill="var(--bg)" />
          <rect x="0" y="60" width="330" height="80" fill="var(--muted)" />
          <polygon points="120,60 210,60 260,140 70,140" fill="var(--ink)" opacity="0.25" />
          <polygon points="140,60 190,60 250,140 80,140" fill="var(--muted)" />
          <g stroke="var(--bg)" strokeWidth="4" strokeDasharray="14 12">
            <line x1="165" y1="62" x2="165" y2="140" />
          </g>
          <path
            d="M200 108 L214 96 L232 100 L238 114 L228 126 L208 122 Z"
            fill="var(--ink)"
          />
          <rect
            x={box.x}
            y={box.y}
            width={box.w}
            height={box.h}
            fill="none"
            stroke="var(--warn)"
            strokeWidth="2"
            strokeDasharray="5 4"
          />
          <rect x={box.x} y={box.y - 18} width="94" height="16" rx="3" fill="var(--warn)" />
          <text
            x={box.x + 6}
            y={box.y - 6}
            fontFamily="ui-monospace, monospace"
            fontSize="12"
            fontWeight="600"
            fill="var(--ink)"
          >
            {label}
          </text>
        </svg>

        <div className="review-player__controls" role="group" aria-label={strings.tripReview.scrubber}>
          <button
            type="button"
            className="icon-btn review-player__play"
            aria-label={playing ? strings.tripReview.pause : strings.tripReview.play}
            onClick={onTogglePlay}
          >
            <Icon name={playing ? 'pause' : 'play_arrow'} size={26} filled />
          </button>
          <span className="review-player__time">{formatDuration(Math.floor(timeS))}</span>
          <div
            ref={trackRef}
            className="review-scrub"
            role="slider"
            tabIndex={0}
            aria-valuemin={0}
            aria-valuemax={durationS}
            aria-valuenow={Math.round(timeS)}
            aria-label={strings.tripReview.scrubber}
            onPointerDown={(e) => {
              (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
              seekFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.buttons !== 1) return;
              seekFromClientX(e.clientX);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') onSeek(Math.min(durationS, timeS + 1));
              if (e.key === 'ArrowLeft') onSeek(Math.max(0, timeS - 1));
            }}
          >
            <div className="review-scrub__fill" style={{ width: `${progress * 100}%` }} />
            <div className="review-scrub__knob" style={{ left: `${progress * 100}%` }} />
          </div>
          <span className="review-player__time">{formatDuration(durationS)}</span>
        </div>
      </div>

      <div className="review-imu">
        <div className="review-imu__trace">
          <Trace samples={samples} threshold={-0.35} height={72} label="Motion trace for this event" />
          <div
            className="review-imu__playhead"
            style={{ left: `${progress * 100}%` }}
            aria-hidden="true"
          />
        </div>
        <p className="review-shape">{shapeLabel(shape)}</p>
      </div>
    </div>
  );
}
