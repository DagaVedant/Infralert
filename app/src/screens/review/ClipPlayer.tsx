import { useEffect, useRef, useState } from 'react';
import { DetectionPhoto } from '../../components/DetectionPhoto';
import { Icon } from '../../components/Icon';
import { Trace } from '../../components/Trace';
import type { RoadPhoto } from '../../data/photos';
import type { EventShape } from '../../data/types';
import { formatDuration } from '../../lib/format';
import { strings } from '../../strings';

type ClipPlayerProps = {
  samples: number[];
  shape: EventShape;
  /** replaces the motion shape name, for camera only events such as cracks */
  shapeText?: string;
  photo: RoadPhoto;
  clip: Blob | null;
  illustrativePreview: boolean;
  label?: string;
  durationS: number;
  timeS: number;
  playing: boolean;
  deletingClip: boolean;
  onTogglePlay: () => void;
  onSeek: (timeS: number) => void;
  onDeleteClip: () => void;
  onClipError: () => void;
};

function shapeLabel(shape: EventShape): string {
  if (shape === 'pothole') return strings.tripReview.shapePothole;
  if (shape === 'bump') return strings.tripReview.shapeBump;
  return strings.tripReview.shapeSpike;
}

export function ClipPlayer({
  samples,
  shape,
  shapeText,
  photo,
  clip,
  illustrativePreview,
  label,
  durationS,
  timeS,
  playing,
  deletingClip,
  onTogglePlay,
  onSeek,
  onDeleteClip,
  onClipError,
}: ClipPlayerProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef(timeS);
  const playingRef = useRef(playing);
  const onSeekRef = useRef(onSeek);
  const onToggleRef = useRef(onTogglePlay);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  timeRef.current = timeS;
  playingRef.current = playing;
  onSeekRef.current = onSeek;
  onToggleRef.current = onTogglePlay;

  const progress = durationS > 0 ? Math.min(1, Math.max(0, timeS / durationS)) : 0;

  useEffect(() => {
    if (!clip) {
      setClipUrl(null);
      return;
    }
    try {
      const url = URL.createObjectURL(clip);
      setClipUrl(url);
      return () => URL.revokeObjectURL(url);
    } catch {
      setClipUrl(null);
      onClipError();
    }
  }, [clip, onClipError]);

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
        <div className="review-player__frame">
          {clipUrl ? (
            <video
              className="review-player__video"
              src={clipUrl}
              controls
              playsInline
              preload="metadata"
              aria-label={strings.tripReview.storedClipLabel}
              onError={() => {
                setClipUrl(null);
                onClipError();
              }}
            />
          ) : (
            illustrativePreview ? (
              <DetectionPhoto photo={photo} label={label} />
            ) : (
              <p className="review-no-clip">{strings.tripReview.noClip}</p>
            )
          )}
        </div>

        {!clipUrl ? (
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
        ) : null}
      </div>

      {clip ? (
        <div className="review-clip-actions">
          <button
            type="button"
            className="review-clip-delete"
            disabled={deletingClip}
            onClick={onDeleteClip}
          >
            {deletingClip ? strings.tripReview.deletingClip : strings.tripReview.deleteClip}
          </button>
        </div>
      ) : (
        <div className="review-imu">
          <div className="review-imu__trace">
            <Trace samples={samples} threshold={-0.35} height={72} label={strings.tripReview.motionTrace} />
            <div
              className="review-imu__playhead"
              style={{ left: `${progress * 100}%` }}
              aria-hidden="true"
            />
          </div>
          <p className="review-shape">{shapeText ?? shapeLabel(shape)}</p>
        </div>
      )}
    </div>
  );
}
