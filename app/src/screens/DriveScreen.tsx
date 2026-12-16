import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertPill } from '../components/AlertPill';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Skeleton } from '../components/Skeleton';
import { frameIntervalMs } from '../lib/vision/powerSaver';
import { lightingFromLuma, mountProblem, type Lighting, type MountProblem } from '../lib/vision/frameStats';
import { driveQualityStrings } from './driveQuality.strings';
import { Trace } from '../components/Trace';
import { liveTrace, trips } from '../data/mock';
import type { Trip, TripEvent } from '../data/types';
import type { DemoState } from '../lib/demoState';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { formatDistance, formatDuration } from '../lib/format';
import { distanceBetweenM } from '../lib/smoothness';
import { saveLocalTrip } from '../lib/localDriveTrips';
import type { CameraDetection } from '../lib/vision/modelPostprocess';
import {
  requestMotionAccess,
  startDriveCamera,
  type DriveCameraSession,
} from '../lib/vision/driveCamera';
import { startEventClipBuffer, type EventClipBuffer } from '../lib/vision/eventClipRecorder';
import { strings } from '../strings';

const HOLD_MS = 1000;
const CALIBRATE_MS = 2000;
const AHEAD_M = 80;
const DIM_AFTER_MS = 20_000;

type Phase = 'ready' | 'calibrating' | 'watching' | 'paused' | 'summary';

function makeTripSnapshot(
  id: string,
  startedAt: number,
  events: TripEvent[],
  motionActive: boolean,
  distanceM: number,
): Trip {
  return {
    id,
    started_at: new Date(startedAt).toISOString(),
    vehicle: 'car',
    imu_active: motionActive,
    camera_active: true,
    mount_shifts: 0,
    paused_s: 0,
    duration_s: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
    events: [...events],
    passes: 0,
    distance_m: Math.round(distanceM),
  };
}

function phaseFromDemo(state: DemoState): Phase | null {
  if (state === 'ready' || state === 'calibrating' || state === 'watching' || state === 'paused' || state === 'summary') {
    return state;
  }
  return null;
}

export function DriveScreen() {
  const demo = useDemoState();
  const navigate = useNavigate();
  const forced = phaseFromDemo(demo);
  const demoMode = forced !== null;

  const [phase, setPhase] = useState<Phase>(forced ?? 'ready');
  const [calibratePct, setCalibratePct] = useState(0);
  const [holdPct, setHoldPct] = useState(0);
  const [alertShown, setAlertShown] = useState(false);
  const [needleM, setNeedleM] = useState(200);
  const [liveAnnounce, setLiveAnnounce] = useState('');
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraStarted, setCameraStarted] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [missingSensors, setMissingSensors] = useState<Array<'motion' | 'location'>>([]);
  const [wakeLockNotice, setWakeLockNotice] = useState(false);
  const [lighting, setLighting] = useState<Lighting>('good');
  const lightingRef = useRef<Lighting>('good');
  const [mountIssue, setMountIssue] = useState<MountProblem>(null);
  const mountCountRef = useRef(0);
  const speedRef = useRef<number | null>(null);
  const batteryRef = useRef<{ level: number; charging: boolean } | null>(null);
  const [dimmed, setDimmed] = useState(false);
  const [cameraDetection, setCameraDetection] = useState<CameraDetection | null>(null);
  const [motionSamples, setMotionSamples] = useState<number[]>([]);
  const [liveDurationS, setLiveDurationS] = useState(0);
  const [liveEventCount, setLiveEventCount] = useState(0);
  const [currentSpeedKmh, setCurrentSpeedKmh] = useState<number | null>(null);
  const [motionAvailable, setMotionAvailable] = useState(false);
  const [locationAvailable, setLocationAvailable] = useState(false);

  const markSensorMissing = useCallback((sensor: 'motion' | 'location') => {
    setMissingSensors((prev) => (prev.includes(sensor) ? prev : [...prev, sensor]));
  }, []);

  const sensorNoticeNames =
    missingSensors.includes('motion') && missingSensors.includes('location')
      ? strings.drive.sensorMotionAndLocation
      : missingSensors.includes('motion')
        ? strings.drive.sensorMotion
        : missingSensors.includes('location')
          ? strings.drive.sensorLocation
          : '';

  const holdTimer = useRef<number | null>(null);
  const holdStart = useRef<number | null>(null);
  const raf = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraSessionRef = useRef<DriveCameraSession | null>(null);
  const driveAliveRef = useRef(false);
  const wakeLockRef = useRef<{ release(): Promise<void> } | null>(null);
  const motionListenerRef = useRef<((event: DeviceMotionEvent) => void) | null>(null);
  const locationWatchRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const hadDetectionRef = useRef(false);
  const phaseRef = useRef(phase);
  const motionSamplesRef = useRef<number[]>([]);
  const currentLocationRef = useRef<{ lat: number; lon: number } | null>(null);
  const distanceRef = useRef(0);
  const liveTripIdRef = useRef('');
  const liveEventsRef = useRef<TripEvent[]>([]);
  const clipBufferRef = useRef<EventClipBuffer | null>(null);
  phaseRef.current = phase;

  useEffect(() => {
    if (!cameraStarted) return;
    let active = true;
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; charging: boolean }>;
    };
    nav.getBattery?.().then((battery) => {
      if (active) batteryRef.current = { level: battery.level, charging: battery.charging };
    }).catch(() => undefined);
    return () => {
      active = false;
      batteryRef.current = null;
    };
  }, [cameraStarted]);

  useEffect(() => {
    if (!cameraStarted || phase !== 'watching') {
      setDimmed(false);
      return;
    }
    let timer = window.setTimeout(() => setDimmed(true), DIM_AFTER_MS);
    const wake = () => {
      window.clearTimeout(timer);
      setDimmed(false);
      timer = window.setTimeout(() => setDimmed(true), DIM_AFTER_MS);
    };
    window.addEventListener('pointerdown', wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', wake);
    };
  }, [cameraStarted, phase]);

  const persistCurrentTrip = useCallback(() => {
    if (!liveTripIdRef.current || !startedAtRef.current) return;
    try {
      saveLocalTrip(
        makeTripSnapshot(
          liveTripIdRef.current,
          startedAtRef.current,
          liveEventsRef.current,
          motionAvailable,
          distanceRef.current,
        ),
      );
    } catch {
      setCameraError(true);
    }
  }, [motionAvailable]);

  const stopCamera = useCallback(() => {
    driveAliveRef.current = false;
    clipBufferRef.current?.stop();
    clipBufferRef.current = null;
    cameraSessionRef.current?.stop();
    cameraSessionRef.current = null;
    if (motionListenerRef.current) {
      window.removeEventListener('devicemotion', motionListenerRef.current);
      motionListenerRef.current = null;
    }
    if (locationWatchRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(locationWatchRef.current);
      locationWatchRef.current = null;
    }
    const wakeLock = wakeLockRef.current;
    wakeLockRef.current = null;
    if (wakeLock) void wakeLock.release().catch(() => undefined);
    setCameraStarted(false);
    setCameraStarting(false);
  }, []);

  const onCameraDetections = useCallback((detections: CameraDetection[]) => {
    if (!demoMode && phaseRef.current !== 'watching') return;
    const current = detections[0] ?? null;
    setCameraDetection(current);
    setAlertShown(Boolean(current));
    if (
      current &&
      phaseRef.current === 'watching' &&
      !hadDetectionRef.current &&
      liveTripIdRef.current
    ) {
      const eventId = globalThis.crypto?.randomUUID?.() ?? `event-${Date.now()}`;
      const location = currentLocationRef.current;
      const event: TripEvent = {
        id: eventId,
        category: current.category,
        shape: current.category === 'pothole' ? 'pothole' : 'spike',
        severity: 'medium',
        severity_score: current.confidence * 100,
        recorded_at: new Date().toISOString(),
        lat: location?.lat ?? 0,
        lon: location?.lon ?? 0,
        location_known: location !== null,
        imu_samples: [...motionSamplesRef.current],
        model_class: current.category,
        model_conf: current.confidence,
        keep: true,
        lighting: lightingRef.current,
      };
      liveEventsRef.current = [...liveEventsRef.current, event];
      setLiveEventCount(liveEventsRef.current.length);
      persistCurrentTrip();
      clipBufferRef.current?.capture(
        eventId,
        () => undefined,
        () => setCameraError(true),
      );
      setLiveAnnounce(strings.drive.ahead(strings.category[current.category], formatDistance(0)));
    }
    hadDetectionRef.current = Boolean(current);
  }, [demoMode, persistCurrentTrip]);

  useEffect(() => {
    if (forced) setPhase(forced);
  }, [forced]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  useEffect(() => {
    if (phase !== 'watching' || demoMode) return;
    const timer = window.setInterval(() => {
      setLiveDurationS(Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, demoMode]);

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
      if (demoMode) {
        setAlertShown(false);
        setNeedleM(200);
      }
      return;
    }
    if (!demoMode) return;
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
  }, [phase, demoMode]);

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
    if (!demoMode) persistCurrentTrip();
    stopCamera();
    setLiveAnnounce(strings.drive.holdDone);
    setPhase('summary');
  }, [clearHold, demoMode, persistCurrentTrip, stopCamera]);

  const startDrive = async () => {
    setCameraError(false);
    setMissingSensors([]);
    setWakeLockNotice(false);
    if (demoMode) {
      setPhase('calibrating');
      setLiveAnnounce(strings.drive.calibrating);
      return;
    }

    const video = videoRef.current;
    if (!video || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(true);
      return;
    }

    driveAliveRef.current = true;
    setCameraStarting(true);
    const motionPermission = requestMotionAccess();
    try {
      const session = await startDriveCamera(
        video,
        onCameraDetections,
        () => {
          if (driveAliveRef.current) setCameraError(true);
        },
        (early) => {
          if (!driveAliveRef.current) {
            early.stop();
            return;
          }
          cameraSessionRef.current = early;
        },
        (stats) => {
          if (!driveAliveRef.current) return;
          const problem = mountProblem(stats);
          mountCountRef.current = problem ? mountCountRef.current + 1 : 0;
          setMountIssue(mountCountRef.current >= 2 ? problem : null);
          const next = lightingFromLuma(stats.luma);
          if (next !== lightingRef.current) {
            lightingRef.current = next;
            setLighting(next);
            if (next !== 'good') {
              setLiveAnnounce(driveQualityStrings.lowLightSpoken);
              try {
                window.speechSynthesis?.speak(new SpeechSynthesisUtterance(driveQualityStrings.lowLightSpoken));
              } catch {
                // speech is optional
              }
            }
          }
        },
        () =>
          frameIntervalMs({
            speedKmh: speedRef.current,
            batteryLevel: batteryRef.current?.level ?? null,
            charging: batteryRef.current?.charging ?? null,
          }),
      );
      if (!driveAliveRef.current) {
        session.stop();
        cameraSessionRef.current = null;
        return;
      }
      cameraSessionRef.current = session;
      clipBufferRef.current?.stop();
      clipBufferRef.current = startEventClipBuffer(session.stream);
      setCameraStarted(true);
      startedAtRef.current = Date.now();
      liveTripIdRef.current = globalThis.crypto?.randomUUID?.() ?? `trip-${startedAtRef.current}`;
      distanceRef.current = 0;
      lightingRef.current = 'good';
      setLighting('good');
      mountCountRef.current = 0;
      setMountIssue(null);
      liveEventsRef.current = [];
      motionSamplesRef.current = [];
      currentLocationRef.current = null;
      hadDetectionRef.current = false;
      setLiveEventCount(0);
      setLiveDurationS(0);
      setMotionSamples([]);
      setCameraDetection(null);
      setMotionAvailable(false);
      setLocationAvailable(false);

      void motionPermission.then((motionGranted) => {
        if (!driveAliveRef.current) return;
        setMotionAvailable(motionGranted);
        if (!motionGranted) {
          markSensorMissing('motion');
          return;
        }
        const listener = (event: DeviceMotionEvent) => {
          if (!driveAliveRef.current) return;
          const value = event.accelerationIncludingGravity?.z;
          if (typeof value !== 'number' || !Number.isFinite(value)) return;
          const samples = [...motionSamplesRef.current.slice(-63), value / 9.80665];
          motionSamplesRef.current = samples;
          setMotionSamples(samples);
        };
        motionListenerRef.current = listener;
        window.addEventListener('devicemotion', listener);
        if (!driveAliveRef.current) {
          window.removeEventListener('devicemotion', listener);
          motionListenerRef.current = null;
        }
      });

      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            if (!driveAliveRef.current) return;
            currentLocationRef.current = {
              lat: position.coords.latitude,
              lon: position.coords.longitude,
            };
            setLocationAvailable(true);
            locationWatchRef.current = navigator.geolocation.watchPosition(
              (next) => {
                if (!driveAliveRef.current) return;
                const point = { lat: next.coords.latitude, lon: next.coords.longitude };
                const prev = currentLocationRef.current;
                if (prev) {
                  const step = distanceBetweenM(prev, point);
                  if (step < 500) distanceRef.current += step;
                }
                currentLocationRef.current = point;
                speedRef.current = next.coords.speed == null ? null : next.coords.speed * 3.6;
                setCurrentSpeedKmh(speedRef.current);
              },
              () => {
                if (driveAliveRef.current) setCurrentSpeedKmh(null);
              },
              { enableHighAccuracy: true, maximumAge: 2_000 },
            );
            if (!driveAliveRef.current && locationWatchRef.current !== null) {
              navigator.geolocation.clearWatch(locationWatchRef.current);
              locationWatchRef.current = null;
            }
          },
          () => {
            if (!driveAliveRef.current) return;
            setLocationAvailable(false);
            markSensorMissing('location');
          },
          { enableHighAccuracy: true, maximumAge: 10_000, timeout: 10_000 },
        );
      } else if (driveAliveRef.current) {
        markSensorMissing('location');
      }

      if (!driveAliveRef.current) return;

      const wakeLock = (navigator as Navigator & {
        wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> };
      }).wakeLock;
      if (wakeLock) {
        try {
          const lock = await wakeLock.request('screen');
          if (!driveAliveRef.current) {
            void lock.release().catch(() => undefined);
            return;
          }
          wakeLockRef.current = lock;
        } catch {
          if (driveAliveRef.current) setWakeLockNotice(true);
        }
      } else if (driveAliveRef.current) {
        setWakeLockNotice(true);
      }

      if (!driveAliveRef.current) return;

      setPhase('calibrating');
      setLiveAnnounce(strings.drive.calibrating);
    } catch {
      if (!driveAliveRef.current) return;
      stopCamera();
      setCameraError(true);
    } finally {
      if (driveAliveRef.current) setCameraStarting(false);
    }
  };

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

  const closeDrive = () => {
    if (!demoMode) persistCurrentTrip();
    stopCamera();
    navigate('/map');
  };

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
            onClick={closeDrive}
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
            onClick={closeDrive}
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

  return (
    <div className="screen drive-screen">
      <div className="drive-body">
        <div className={`drive-camera-frame${cameraStarted ? ' is-active' : ''}`}>
          <video
            ref={videoRef}
            className="drive-camera-preview"
            muted
            playsInline
            aria-label={cameraStarted ? strings.drive.cameraPreview : undefined}
            aria-hidden={!cameraStarted}
          />
          {cameraStarted ? (
            <svg className="drive-mount-guide" viewBox="0 0 160 90" preserveAspectRatio="none" aria-hidden="true">
              <line x1="0" y1="40" x2="160" y2="40" />
              <path d="M62 40 L10 90 M98 40 L150 90" />
            </svg>
          ) : null}
          {cameraStarted && cameraDetection ? (
            <div
              className="drive-detection-box"
              style={{
                left: `${cameraDetection.box.x * 100}%`,
                top: `${cameraDetection.box.y * 100}%`,
                width: `${cameraDetection.box.width * 100}%`,
                height: `${cameraDetection.box.height * 100}%`,
              }}
              aria-hidden="true"
            />
          ) : null}
        </div>
        {cameraStarted && phase !== 'watching' ? (
          <p className="drive-ready__body">{driveQualityStrings.mountGuide}</p>
        ) : null}
        <div className="sr-only" aria-live="polite">
          {liveAnnounce}
        </div>

        <button
          type="button"
          className="icon-btn drive-close"
          aria-label="Close drive mode"
          onClick={closeDrive}
        >
          <Icon name="close" />
        </button>

        {isOffline(demo) ? (
          <Banner variant="offline">
            <strong>{strings.drive.offlineTitle}</strong>
            <div>{strings.drive.offlineBody}</div>
          </Banner>
        ) : null}
        {cameraError ? (
          <Banner variant="error">
            <strong>{strings.drive.errorTitle}</strong>
            <div>{strings.drive.errorBody}</div>
          </Banner>
        ) : null}
        {missingSensors.length > 0 ? (
          <Banner variant="info">
            <strong>{strings.drive.sensorNoticeTitle}</strong>
            <div>{strings.drive.sensorNoticeBody(sensorNoticeNames)}</div>
          </Banner>
        ) : null}
        {dimmed ? (
          <div className="drive-dim" role="presentation" aria-hidden="true" />
        ) : null}
        {mountIssue && cameraStarted ? (
          <Banner variant="info">
            <strong>{driveQualityStrings.mountTitle}</strong>
            <div>{mountIssue === 'sky' ? driveQualityStrings.mountSky : driveQualityStrings.mountDashboard}</div>
          </Banner>
        ) : null}
        {lighting !== 'good' && cameraStarted ? (
          <Banner variant="info">
            <strong>{driveQualityStrings.lowLightTitle}</strong>
            <div>{driveQualityStrings.lowLightBody}</div>
          </Banner>
        ) : null}
        {wakeLockNotice ? (
          <Banner variant="info">
            <strong>{strings.drive.wakeLockNoticeTitle}</strong>
            <div>{strings.drive.wakeLockNoticeBody}</div>
          </Banner>
        ) : null}

        {phase === 'ready' ? (
          <>
            <h2 className="drive-status">{strings.drive.readyTitle}</h2>
            <p className="drive-ready__body">{strings.drive.readyBody}</p>
            <Group className="drive-checklist">
              <Row
                title={strings.drive.camera}
                trailing={demoMode ? strings.drive.ready : strings.drive.startsAfterStart}
              />
              <Row
                title={strings.drive.motionSensors}
                trailing={
                  demoMode
                    ? strings.drive.ready
                    : motionAvailable
                      ? strings.drive.ready
                      : strings.drive.notChecked
                }
              />
              <Row
                title={strings.drive.location}
                trailing={
                  demoMode
                    ? strings.drive.ready
                    : locationAvailable
                      ? strings.drive.ready
                      : strings.drive.notChecked
                }
              />
              <Row title={strings.drive.mountCheck} trailing={strings.drive.phoneLevelOk} />
            </Group>
            <div className="drive-ready__actions">
              <Button
                variant="secondary"
                loading={cameraStarting}
                onClick={() => void startDrive()}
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
                <span className="drive-stats__num">
                  {formatDuration(demoMode ? trips[0].duration_s : liveDurationS)}
                </span>
                <span className="drive-stats__label">{strings.drive.tripTimer}</span>
              </div>
              <div>
                <span className="drive-stats__num">
                  {demoMode ? trips[0].events.length : liveEventCount}
                </span>
                <span className="drive-stats__label">{strings.drive.eventsCaptured}</span>
              </div>
              <div>
                <span className="drive-stats__num">
                  {demoMode
                    ? strings.drive.speedKmh(38)
                    : currentSpeedKmh == null
                      ? strings.drive.speedUnknown
                      : strings.drive.speedKmh(Math.round(currentSpeedKmh))}
                </span>
                <span className="drive-stats__label">{strings.drive.speed}</span>
              </div>
            </div>

            <div className="drive-trace">
              <p className="drive-trace__title">{strings.drive.traceTitle}</p>
              <Trace
                samples={demoMode ? liveTrace : motionSamples}
                label={strings.drive.traceTitle}
              />
            </div>

            <div className="hazard-zone">
              {alertShown ? (
                <AlertPill
                  title={strings.drive.detectionTitle(
                    strings.category[cameraDetection?.category ?? 'pothole'],
                    demoMode ? 82 : Math.round((cameraDetection?.confidence ?? 0) * 100),
                  )}
                  distance={demoMode ? formatDistance(needleM) : strings.drive.unknownValue}
                  lane={strings.drive.unknownValue}
                  distanceLabel={strings.drive.distanceLabel}
                  laneLabel={strings.drive.laneLabel}
                  expandLabel={strings.drive.showAlertDetails}
                  collapseLabel={strings.drive.hideAlertDetails}
                />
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
                <Row
                  title={strings.drive.events}
                  trailing={String(demoMode ? trips[0].events.length : liveEventCount)}
                />
                {demoMode ? (
                  <>
                    <Row title={strings.drive.passes} trailing={String(trips[0].passes)} />
                    <Row title={strings.drive.mountShifts} trailing={String(trips[0].mount_shifts)} />
                    <Row title={strings.drive.timePaused} trailing={formatDuration(trips[0].paused_s)} />
                  </>
                ) : null}
              </Group>
              <Button
                variant="secondary"
                onClick={() => {
                  persistCurrentTrip();
                  navigate(`/trip/${demoMode ? 't1' : liveTripIdRef.current}/review`);
                }}
              >
                {strings.drive.reviewTrip}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
