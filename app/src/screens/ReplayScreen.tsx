import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { Skeleton } from '../components/Skeleton';
import { DetectionPhoto } from '../components/DetectionPhoto';
import { getReplayRun } from '../data/mock';
import { photos } from '../data/photos';
import { isEmpty, isError, isLive, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { formatDuration, formatNumber } from '../lib/format';
import { strings } from '../strings';
import {
  DEFAULT_DETECTOR_PARAMS,
  type DetectorParams,
  runThresholdDetection,
} from './dev/detect';
import { ReplayImuGraph } from './dev/ReplayImuGraph';
import { RunReplay } from './replay/RunReplay';
import './ReplayScreen.css';

export function ReplayScreen() {
  const { id = '' } = useParams();
  const state = useDemoState();
  // real runs come from recorder mode or an exported file; the demo keeps its sample run
  if (isLive(state)) return <RunReplay id={id} offline={isOffline(state)} />;
  return <DemoReplay id={id} />;
}

function DemoReplay({ id }: { id: string }) {
  const state = useDemoState();
  const navigate = useNavigate();
  const run = getReplayRun(id);

  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [params, setParams] = useState<DetectorParams>(DEFAULT_DETECTOR_PARAMS);
  const [paramsOpen, setParamsOpen] = useState(false);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef<number | null>(null);

  const loading = isLoading(state);
  const empty = isEmpty(state) || (!loading && !run);
  const error = isError(state);
  const offline = isOffline(state);

  const markers = useMemo(() => {
    if (!run) return [];
    return runThresholdDetection(run.samples, run.speeds, run.sample_hz, params);
  }, [run, params]);

  const frameLabel = useMemo(() => {
    if (!run) return undefined;
    const near = run.frames.find((f) => Math.abs(f.t - t) <= 0.5);
    return near?.label;
  }, [run, t]);

  useEffect(() => {
    if (!playing || !run) return;
    const tick = (now: number) => {
      if (lastRef.current == null) lastRef.current = now;
      const dt = (now - lastRef.current) / 1000;
      lastRef.current = now;
      setT((prev) => {
        const next = prev + dt;
        if (next >= run.duration_s) {
          setPlaying(false);
          return run.duration_s;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastRef.current = null;
    };
  }, [playing, run]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!run) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        setPlaying(false);
        setT((prev) => Math.min(run.duration_s, prev + 1 / run.sample_hz));
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setPlaying(false);
        setT((prev) => Math.max(0, prev - 1 / run.sample_hz));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [run]);

  if (loading) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.replayScreen.title} />
        <div className="screen-scroll">
          <Skeleton rows={6} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.replayScreen.title} />
        <div className="screen-scroll">
          <Banner variant="error">
            <strong>{strings.replayScreen.errorTitle}</strong>
            <div>{strings.replayScreen.errorBody}</div>
          </Banner>
          <EmptyState
            icon="error"
            title={strings.replayScreen.errorTitle}
            body={strings.replayScreen.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty || !run) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.replayScreen.title} />
        <div className="screen-scroll">
          <EmptyState
            icon="movie"
            title={strings.replayScreen.emptyTitle}
            body={strings.replayScreen.emptyBody}
            actionLabel={strings.common.emptyAction}
            onAction={() => navigate('/map')}
          />
        </div>
      </div>
    );
  }

  const playhead = run.duration_s > 0 ? t / run.duration_s : 0;
  const sampleIndex = Math.min(
    run.samples.length - 1,
    Math.max(0, Math.round(t * run.sample_hz)),
  );
  const liveSpeed = run.speeds[sampleIndex] ?? 0;
  const liveDev = run.samples[sampleIndex] ?? 0;

  const paramsPanel = (
    <div className="replay-params">
      <div className="replay-params__head">
        <h2>{strings.replayScreen.paramsTitle}</h2>
        <button
          type="button"
          className="icon-btn replay-params__close"
          aria-label={strings.replayScreen.closeParams}
          onClick={() => setParamsOpen(false)}
        >
          <Icon name="close" />
        </button>
      </div>
      <label className="replay-slider">
        <span>
          {strings.replayScreen.threshold}
          <span className="replay-slider__val">{formatNumber(params.thresholdG, 2)}</span>
        </span>
        <input
          type="range"
          min={0.15}
          max={0.8}
          step={0.01}
          value={params.thresholdG}
          onChange={(e) =>
            setParams((p) => ({ ...p, thresholdG: Number(e.target.value) }))
          }
        />
      </label>
      <label className="replay-slider">
        <span>
          {strings.replayScreen.minSpeed}
          <span className="replay-slider__val">{formatNumber(params.minSpeedKmh, 0)}</span>
        </span>
        <input
          type="range"
          min={0}
          max={30}
          step={1}
          value={params.minSpeedKmh}
          onChange={(e) =>
            setParams((p) => ({ ...p, minSpeedKmh: Number(e.target.value) }))
          }
        />
      </label>
      <label className="replay-slider">
        <span>
          {strings.replayScreen.shapeWindow}
          <span className="replay-slider__val">{formatNumber(params.shapeWindowS, 2)}</span>
        </span>
        <input
          type="range"
          min={0.2}
          max={1.5}
          step={0.05}
          value={params.shapeWindowS}
          onChange={(e) =>
            setParams((p) => ({ ...p, shapeWindowS: Number(e.target.value) }))
          }
        />
      </label>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setParams(DEFAULT_DETECTOR_PARAMS)}
      >
        {strings.replayScreen.resetParams}
      </Button>
      <p className="replay-params__count" role="status">
        {markers.length} detection{markers.length === 1 ? '' : 's'}
      </p>
    </div>
  );

  return (
    <div className="screen replay-screen">
      <AppBar
        showBack
        title={strings.replayScreen.title}
        trailing={
          <button
            type="button"
            className="icon-btn"
            aria-label={strings.replayScreen.openParams}
            onClick={() => setParamsOpen(true)}
          >
            <Icon name="tune" />
          </button>
        }
      />
      <div className="replay-layout">
        <div className="replay-main">
          {offline ? (
            <Banner variant="offline">
              <strong>{strings.replayScreen.offlineTitle}</strong>
              <div>{strings.replayScreen.offlineBody}</div>
            </Banner>
          ) : null}

          <p className="replay-run-title">{run.title}</p>

          <div className="replay-player">
            <div className="replay-player__frame">
              <DetectionPhoto
                photo={photos.dirtRoad}
                label={frameLabel}
                className="replay-player__photo"
              />
            </div>
            <div className="replay-controls" role="group" aria-label={strings.replayScreen.timeline}>
              <button
                type="button"
                className="icon-btn"
                aria-label={playing ? strings.replayScreen.pause : strings.replayScreen.play}
                onClick={() => setPlaying((p) => !p)}
              >
                <Icon name={playing ? 'pause' : 'play_arrow'} size={26} />
              </button>
              <span className="replay-time">{formatDuration(t)}</span>
              <input
                className="replay-scrub"
                type="range"
                min={0}
                max={run.duration_s}
                step={1 / run.sample_hz}
                value={t}
                aria-label={strings.replayScreen.timeline}
                onChange={(e) => {
                  setPlaying(false);
                  setT(Number(e.target.value));
                }}
              />
              <span className="replay-time">{formatDuration(run.duration_s)}</span>
            </div>
          </div>

          <div className="replay-imu-block">
            <ReplayImuGraph
              samples={run.samples}
              threshold={params.thresholdG}
              markers={markers}
              playhead={playhead}
              label={strings.replayScreen.imuLabel}
            />
            <p className="replay-readout">
              <span>dev {formatNumber(liveDev, 3)} g</span>
              <span>{formatNumber(liveSpeed, 0)} km/h</span>
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="replay-params-btn"
              onClick={() => setParamsOpen(true)}
            >
              Parameters
            </Button>
          </div>
        </div>

        <aside className={`replay-aside${paramsOpen ? ' open' : ''}`}>
          {paramsPanel}
        </aside>
      </div>

      {paramsOpen ? (
        <button
          type="button"
          className="replay-sheet-backdrop"
          aria-label={strings.replayScreen.closeParams}
          onClick={() => setParamsOpen(false)}
        />
      ) : null}
    </div>
  );
}
