import { categoryPaths } from '../components/hazardIcons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { DistanceGauge } from '../components/DistanceGauge';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Skeleton } from '../components/Skeleton';
import { Trace } from '../components/Trace';
import { liveTrace, trips } from '../data/mock';
import type { DemoState } from '../lib/demoState';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { formatDistance, formatDuration } from '../lib/format';
import { strings } from '../strings';

const HOLD_MS = 1000;
const CALIBRATE_MS = 2000;
const AHEAD_M = 80;

type Phase = 'ready' | 'calibrating' | 'watching' | 'paused' | 'summary';

function phaseFromDemo(state: DemoState): Phase | null {
  if (state === 'ready' || state === 'calibrating' || state === 'watching' || state === 'paused' || state === 'summary') {
    return state;
  }
  if (state === 'default') return null;
  return null;
}

export function DriveScreen() {
  const demo = useDemoState('ready');
  const navigate = useNavigate();
  const forced = phaseFromDemo(demo);

  const [phase, setPhase] = useState<Phase>(forced ?? 'ready');
  const [calibratePct, setCalibratePct] = useState(0);
  const [holdPct, setHoldPct] = useState(0);
  const [alertShown, setAlertShown] = useState(false);
  const [needleM, setNeedleM] = useState(200);
  const [liveAnnounce, setLiveAnnounce] = useState('');

  const holdTimer = useRef<number | null>(null);
  const holdStart = useRef<number | null>(null);
  const raf = useRef<number | null>(null);
  const stopped = useRef(true);

  useEffect(() => {
    if (forced) setPhase(forced);
  }, [forced]);

  useEffect(() => {
    if (phase !== 'calibrating') return;
    setCalibratePct(0);
    const start = performance.now();
    let id = 0;
    const tick = (now: number) => {
      const pct = Math.min(100, ((now - start) / CALIBRATE_MS) * 100);
      setCalibratePct(pct);
      if (pct >= 100) {
        if (!forced) setPhase('watching');
        return;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [phase, forced]);

  useEffect(() => {
    if (phase !== 'watching') {
      setAlertShown(false);
      setNeedleM(200);
      return;
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(
      () => {
        setAlertShown(true);
        setNeedleM(AHEAD_M);
        setLiveAnnounce(strings.drive.ahead(strings.category.pothole, formatDistance(AHEAD_M)));
      },
      reduced ? 0 : 400,
    );
    return () => window.clearTimeout(t);
  }, [phase]);

  const clearHold = useCallback(() => {
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    if (raf.current) cancelAnimationFrame(raf.current);
    holdTimer.current = null;
    holdStart.current = null;
    raf.current = null;
    setHoldPct(0);
  }, []);

  const finishHold = useCallback(() => {
    clearHold();
    setLiveAnnounce(strings.drive.holdDone);
    setPhase('summary');
  }, [clearHold]);

  const startHold = useCallback(() => {
    if (phase !== 'watching' && phase !== 'paused') return;
    clearHold();
    holdStart.current = performance.now();
    setLiveAnnounce(strings.drive.holdProgress);

    const tick = (now: number) => {
      if (!holdStart.current) return;
      const pct = Math.min(100, ((now - holdStart.current) / HOLD_MS) * 100);
      setHoldPct(pct);
      if (pct >= 100) {
        finishHold();
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }, [phase, clearHold, finishHold]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      e.preventDefault();
      startHold();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      clearHold();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [startHold, clearHold]);

  if (isLoading(demo)) {
    return (
      <div className="screen drive-screen">
        <div className="drive-body">
          <Skeleton rows={5} />
        </div>
      </div>
    );
  }

  if (isError(demo)) {
    return (
      <div className="screen drive-screen">
        <div className="drive-body">
          <button
            type="button"
            className="icon-btn drive-close"
            aria-label="Close drive mode"
            onClick={() => navigate('/map')}
          >
            <Icon name="close" />
          </button>
          <EmptyState
            icon="error"
            title={strings.drive.errorTitle}
            body={strings.drive.errorBody}
          />
        </div>
      </div>
    );
  }

  if (isEmpty(demo)) {
    return (
      <div className="screen drive-screen">
        <div className="drive-body">
          <button
            type="button"
            className="icon-btn drive-close"
            aria-label="Close drive mode"
            onClick={() => navigate('/map')}
          >
            <Icon name="close" />
          </button>
          <EmptyState
            icon="directions_car"
            title={strings.drive.emptyTitle}
            body={strings.drive.emptyBody}
          />
        </div>
      </div>
    );
  }

  const trip = trips[0];
  const canStart = stopped.current;

  return (
    <div className="screen drive-screen">
      <div className="drive-body">
        <div className="sr-only" aria-live="polite">
          {liveAnnounce}
        </div>

        <button
          type="button"
          className="icon-btn drive-close"
          aria-label="Close drive mode"
          onClick={() => navigate('/map')}
        >
          <Icon name="close" />
        </button>

        {isOffline(demo) ? (
          <Banner variant="offline">
            <strong>{strings.drive.offlineTitle}</strong>
            <div>{strings.drive.offlineBody}</div>
          </Banner>
        ) : null}

        {phase === 'ready' ? (
          <>
            <h2 className="drive-status">{strings.drive.readyTitle}</h2>
            <p className="drive-ready__body">{strings.drive.readyBody}</p>
            <Group className="drive-checklist">
              <Row title="Camera" trailing="Ready" />
              <Row title="Motion sensors" trailing="Ready" />
              <Row title="Location" trailing="Ready" />
              <Row title="Mount check" trailing="Phone level: OK" />
            </Group>
            <div className="drive-ready__actions">
              {!canStart ? <p className="drive-ready__hint">{strings.drive.startDisabled}</p> : null}
              <Button
                variant="secondary"
                disabled={!canStart}
                onClick={() => {
                  setPhase('calibrating');
                  setLiveAnnounce(strings.drive.calibrating);
                }}
              >
                {strings.drive.start}
              </Button>
            </div>
          </>
        ) : null}

        {phase === 'calibrating' ? (
          <>
            <h2 className="drive-status">{strings.drive.calibrating}</h2>
            <p className="drive-calibrate__body">{strings.drive.calibratingBody}</p>
            <div
              className="calibrate-bar"
              role="progressbar"
              aria-valuenow={Math.round(calibratePct)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="calibrate-bar__fill" style={{ width: `${calibratePct}%` }} />
            </div>
          </>
        ) : null}

        {phase === 'watching' || phase === 'paused' ? (
          <>
            <h2 className="drive-status">
              {phase === 'paused' ? strings.drive.paused : strings.drive.watching}
            </h2>

            <div className="drive-stats">
              <div>
                <span className="drive-stats__num">{formatDuration(trip.duration_s)}</span>
                <span className="drive-stats__label">{strings.drive.tripTimer}</span>
              </div>
              <div>
                <span className="drive-stats__num">{trip.events.length}</span>
                <span className="drive-stats__label">{strings.drive.eventsCaptured}</span>
              </div>
              <div>
                <span className="drive-stats__num">38 km/h</span>
                <span className="drive-stats__label">{strings.drive.speed}</span>
              </div>
            </div>

            <div className="drive-trace">
              <p className="drive-trace__title">{strings.drive.traceTitle}</p>
              <Trace samples={liveTrace} label={strings.drive.traceTitle} />
            </div>

            <div className="hazard-zone">
              {alertShown ? (
                <>
                  <div className="hazard-block">
                    <div className={`hazard-block__diamond${alertShown ? ' show' : ''}`}>
                      <svg
                        width="136"
                        height="136"
                        viewBox="0 0 118 118"
                        role="img"
                        aria-label="Pothole warning sign"
                      >
                        <polygon
                          points="59,6 112,59 59,112 6,59"
                          fill="var(--warn)"
                          stroke="var(--ink)"
                          strokeWidth="3"
                        />
                        <polygon
                          points="59,14 104,59 59,104 14,59"
                          fill="none"
                          stroke="var(--ink)"
                          strokeWidth="2"
                        />
                        <g
                          transform="translate(35 37) scale(2)"
                          color="var(--ink)"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          dangerouslySetInnerHTML={{ __html: categoryPaths.pothole }}
                        />
                      </svg>
                    </div>
                    <div className="hazard-block__gauge">
                      <DistanceGauge metres={needleM} animate />
                    </div>
                  </div>
                  <div className="ahead-copy">
                    <p className="ahead-copy__text">
                      {strings.drive.ahead(strings.category.pothole, formatDistance(AHEAD_M))}
                    </p>
                    <p className="ahead-copy__meta">
                      <span className="ahead-copy__sev">{strings.severity.medium}</span>
                      {strings.drive.aheadConfirmedBy(4)}
                    </p>
                  </div>
                </>
              ) : null}
            </div>

            <button
              type="button"
              className="hold-stop"
              aria-label={strings.drive.holdToStop}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                startHold();
              }}
              onPointerUp={clearHold}
              onPointerCancel={clearHold}
              onContextMenu={(e) => e.preventDefault()}
            >
              <span className="hold-stop__fill" style={{ width: `${holdPct}%` }} aria-hidden="true" />
              <span className="hold-stop__label">{strings.drive.holdToStop}</span>
            </button>
          </>
        ) : null}

        {phase === 'summary' ? (
          <>
            <h2 className="drive-status">{strings.drive.summaryTitle}</h2>
            <div className="drive-summary">
              <Group>
                <Row title={strings.drive.events} trailing={String(trip.events.length)} />
                <Row title={strings.drive.passes} trailing={String(trip.passes)} />
                <Row title={strings.drive.mountShifts} trailing={String(trip.mount_shifts)} />
                <Row title={strings.drive.timePaused} trailing={formatDuration(trip.paused_s)} />
              </Group>
              <Button variant="secondary" onClick={() => navigate('/trip/t1/review')}>
                {strings.drive.reviewTrip}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
