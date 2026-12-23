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
import { savePhoto } from '../lib/hazardPhotos';
import { blurVideoFrame } from '../lib/photoBlur';
import { lightingFromLuma, mountProblem, type Lighting, type MountProblem } from '../lib/vision/frameStats';
import { driveQualityStrings } from './driveQuality.strings';
import { Trace } from '../components/Trace';
import { PageTitle } from '../components/PageTitle';
import { liveTrace, trips } from '../data/mock';
import type { HazardPass, Trip, TripEvent } from '../data/types';
import type { DemoState } from '../lib/demoState';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { formatDistance, formatDuration } from '../lib/format';
import { TripDistance } from '../lib/tripDistance';
import { clearActiveDrive, interruptedDrive, markActiveDrive, saveLocalTrip } from '../lib/localDriveTrips';
import { addSegmentDistance } from '../lib/roadSegments';
import { getVehicleProfile, getVehicleType } from '../lib/vehicleProfile';
import { HardHitDetector, totalG } from '../lib/hardHit';
import { newIncidentId, saveIncident } from '../lib/incidentReports';
import { ImuDetector } from '../../../packages/core/detector.ts';
import { keptEventId, pairEvents, tripEventFromImu, voiceMarkEvent } from '../lib/driveEvents';
import { bearingDeg, haversineM } from '../lib/geo';
import { keepScreenOn } from '../lib/wakeLock';
import { fetchHazardsCached, loadHazardCache } from '../lib/hazardCache';
import { PassTracker } from '../lib/passes';
import { HazardAlerter } from '../lib/navigation/hazardAlerts';
import { useRainWarning } from '../lib/weather';
import { SpeechQueue, makeSpeechUtterance } from '../lib/navigation/speech';
import { spokenDistance } from '../lib/navigation/format';
import { getSettings } from '../lib/settings';
import { releaseModel, transcribe } from '../lib/voice/client';
import { parseCommand } from '../lib/voice/commands';
import { listen } from '../lib/voice/mic';
import { answer } from '../lib/assistant';
import { backendConfigured, simulatedData } from '../lib/backend';
import { uuid } from '../lib/uuid';
import type { Hazard } from '../data/types';
import type { CameraDetection } from '../lib/vision/modelPostprocess';
import { cameraTiltDownDeg, estimatePotholeSize } from '../lib/vision/potholeSize';
import {
  requestMotionAccess,
  startDriveCamera,
  type DriveCameraSession,
} from '../lib/vision/driveCamera';
import { startEventClipBuffer, type EventClipBuffer } from '../lib/vision/eventClipRecorder';
import { severityLabel, strings } from '../strings';

const HOLD_MS = 1000;
const PASSENGER_HOLD_MS = 3000;
const CALIBRATE_MS = 5000;
const AHEAD_M = 80;
const DIM_AFTER_MS = 20_000;

type Phase = 'ready' | 'calibrating' | 'watching' | 'paused' | 'summary';

const INCIDENT_PHOTO_WIDTH = 480;
/** Spec 7.1: fewer than 30 motion samples a second for 3 s turns the IMU off. */
const MIN_MOTION_HZ = 30;
const MOTION_CHECK_S = 3;
/** GPS course is noise below this speed (spec 7.2). */
const MIN_HEADING_KMH = 5;
const TRACE_EVERY_MS = 100;
/** How often a running drive is saved, in case the phone restarts the app. */
const SAVE_EVERY_MS = 5_000;
/** A spoken hazard alert stays on screen this long. */
const HAZARD_ALERT_MS = 8_000;

/** A small JPEG of the current camera frame for an incident report, or null. */
function grabFrame(video: HTMLVideoElement | null): string | null {
  if (!video || video.videoWidth === 0 || video.videoHeight === 0) return null;
  try {
    const scale = Math.min(1, INCIDENT_PHOTO_WIDTH / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.6);
  } catch {
    return null;
  }
}

function makeTripSnapshot(
  id: string,
  startedAt: number,
  events: TripEvent[],
  motionActive: boolean,
  cameraActive: boolean,
  distanceM: number,
  mountShifts = 0,
  segmentM: Record<string, number> = {},
  passes: HazardPass[] = [],
): Trip {
  const vehicleType = getVehicleType();
  return {
    id,
    started_at: new Date(startedAt).toISOString(),
    vehicle: vehicleType === 'bike' ? 'bike' : 'car',
    vehicle_type: vehicleType,
    imu_active: motionActive,
    camera_active: cameraActive,
    mount_shifts: mountShifts,
    paused_s: 0,
    duration_s: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
    events: [...events],
    passes: passes.length,
    hazard_passes: passes,
    distance_m: Math.round(distanceM),
    segment_m: { ...segmentM },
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
  const pocketMode = getSettings().pocketMode;

  const [phase, setPhase] = useState<Phase>(forced ?? 'ready');
  const [calibratePct, setCalibratePct] = useState(0);
  const [holdPct, setHoldPct] = useState(0);
  const [passenger, setPassenger] = useState(false);
  const [passengerHolding, setPassengerHolding] = useState(false);
  const passengerTimer = useRef<number | null>(null);
  const tiltRef = useRef<number | undefined>(undefined);
  const orientationListenerRef = useRef<((event: DeviceOrientationEvent) => void) | null>(null);
  const [alertShown, setAlertShown] = useState(false);
  const [needleM, setNeedleM] = useState(200);
  const [liveAnnounce, setLiveAnnounce] = useState('');
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraStarted, setCameraStarted] = useState(false);
  const [driveActive, setDriveActive] = useState(false);
  const [interrupted] = useState(() => (demoMode ? null : interruptedDrive()));
  // hazards passed before a restart, which the new tracker does not know about
  const priorPassesRef = useRef<HazardPass[]>([]);
  const [cameraError, setCameraError] = useState(false);
  const [detectionStopped, setDetectionStopped] = useState(false);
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
  const [liveEventCount, setLiveEventCount] = useState(0);
  const [motionAvailable, setMotionAvailable] = useState(false);
  // read through a ref, so allowing motion does not rebuild stopCamera and end the drive
  const motionAvailableRef = useRef(false);
  motionAvailableRef.current = motionAvailable;
  const [incidentCount, setIncidentCount] = useState(0);
  const [imuTooSlow, setImuTooSlow] = useState(false);
  const [hazardAlerts, setHazardAlerts] = useState<{ hazard: Hazard; distanceM: number; seq: number }[]>([]);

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
  const cameraActiveRef = useRef(false);
  const cameraUsedRef = useRef(false);
  const driveAliveRef = useRef(false);
  const wakeLockRef = useRef<(() => void) | null>(null);
  const motionListenerRef = useRef<((event: DeviceMotionEvent) => void) | null>(null);
  const locationWatchRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const hadDetectionRef = useRef(false);
  const phaseRef = useRef(phase);
  const motionSamplesRef = useRef<number[]>([]);
  const traceShownRef = useRef(0);
  const currentLocationRef = useRef<{ lat: number; lon: number } | null>(null);
  const distanceRef = useRef(0);
  const tripDistanceRef = useRef(new TripDistance());
  const segmentMRef = useRef<Record<string, number>>({});
  const accuracyRef = useRef<number | null>(null);
  const hardHitRef = useRef<HardHitDetector | null>(null);
  const detectorRef = useRef<ImuDetector | null>(null);
  const motionStartRef = useRef<number | null>(null);
  const imuOffRef = useRef(false);
  const headingRef = useRef<number | null>(null);
  const lastFixRef = useRef<{ lat: number; lon: number } | null>(null);
  const alerterRef = useRef(new HazardAlerter());
  const passesRef = useRef(new PassTracker());
  const speechRef = useRef<SpeechQueue | null>(null);
  const [answering, setAnswering] = useState(false);
  const hazardsRef = useRef<Hazard[]>([]);
  const raining = useRainWarning(() => currentLocationRef.current, !demoMode);
  const alertTimersRef = useRef<number[]>([]);
  const alertSeqRef = useRef(0);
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
    // the public demo keeps the footage visible, real drives dim to save battery and attention
    if (!driveActive || phase !== 'watching' || simulatedData) {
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
  }, [driveActive, phase]);

  const persistCurrentTrip = useCallback(() => {
    if (!liveTripIdRef.current || !startedAtRef.current) return;
    try {
      saveLocalTrip(
        makeTripSnapshot(
          liveTripIdRef.current,
          startedAtRef.current,
          liveEventsRef.current,
          motionAvailableRef.current && !imuOffRef.current,
          cameraUsedRef.current,
          distanceRef.current,
          detectorRef.current?.gravity.mountShifts ?? 0,
          segmentMRef.current,
          [...priorPassesRef.current, ...passesRef.current.passes()],
        ),
      );
    } catch {
      setCameraError(true);
    }
  }, []);

  useEffect(() => {
    if (!driveActive) return;
    const save = () => {
      persistCurrentTrip();
      markActiveDrive(liveTripIdRef.current);
    };
    save();
    const timer = window.setInterval(save, SAVE_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [driveActive, persistCurrentTrip]);

  const recordIncident = useCallback((peakG: number, troughG: number, shape: TripEvent['shape']) => {
    const location = currentLocationRef.current;
    try {
      saveIncident({
        id: newIncidentId(),
        createdAt: new Date().toISOString(),
        tripId: liveTripIdRef.current || null,
        lat: location?.lat ?? null,
        lon: location?.lon ?? null,
        accuracyM: location ? accuracyRef.current : null,
        lane: null,
        speedKmh: speedRef.current,
        vehicleType: getVehicleType(),
        peakG,
        troughG,
        shape,
        photo: cameraActiveRef.current ? grabFrame(videoRef.current) : null,
      });
      setIncidentCount((n) => n + 1);
    } catch {
      // storage is full: the drive keeps going without the report
    }
  }, []);

  /** Adds an event and returns the id it is kept under, which is the earlier event's when it pairs. */
  const addEvent = useCallback((event: TripEvent): string => {
    const before = liveEventsRef.current;
    liveEventsRef.current = pairEvents(before, event);
    setLiveEventCount(liveEventsRef.current.length);
    persistCurrentTrip();
    if (liveEventsRef.current.length > before.length) {
      clipBufferRef.current?.capture(
        event.id,
        () => undefined,
        () => setCameraError(true),
      );
    }
    return keptEventId(before, liveEventsRef.current, event);
  }, [persistCurrentTrip]);

  /** Hazards close together can come into range on the same fix, and each gets its own alert. */
  const showHazardAlert = useCallback((hazard: Hazard, distanceM: number) => {
    alertSeqRef.current += 1;
    const seq = alertSeqRef.current;
    setHazardAlerts((shown) => [...shown, { hazard, distanceM, seq }]);
    if (getSettings().spokenAlerts) {
      speechRef.current ??= new SpeechQueue();
      speechRef.current.say(
        strings.drive.aheadSpoken(strings.category[hazard.category], spokenDistance(distanceM), hazard.lane),
        'hazard',
      );
    }
    alertTimersRef.current.push(window.setTimeout(
      () => setHazardAlerts((shown) => shown.filter((alert) => alert.seq !== seq)),
      HAZARD_ALERT_MS,
    ));
  }, []);

  const onUtterance = useCallback(async (audio: Float32Array) => {
    if (phaseRef.current !== 'watching' || !liveTripIdRef.current) return;
    const tripId = liveTripIdRef.current;
    // where the car was when the word was said, not when the model finished reading it
    const location = currentLocationRef.current;
    const accuracyM = accuracyRef.current;
    const heading = headingRef.current;
    const speedKmh = speedRef.current;
    let command;
    try {
      command = parseCommand(await transcribe(audio, getSettings().language));
    } catch {
      return;
    }
    if (!command || liveTripIdRef.current !== tripId || phaseRef.current !== 'watching') return;
    const speech = (speechRef.current ??= new SpeechQueue());
    if (command.kind === 'mark') {
      if (!location) {
        speech.say(strings.voice.noLocation, 'info');
        return;
      }
      addEvent(voiceMarkEvent(uuid(), { ...location, accuracyM, heading, speedKmh }));
      speech.say(strings.voice.marked, 'info');
      setLiveAnnounce(strings.voice.marked);
      return;
    }
    cameraSessionRef.current?.setPaused(true);
    setAnswering(true);
    const hit = answer(command.question, loadHazardCache()).hits[0];
    speech.say(hit ? `${hit.text} ${hit.sourceLabel}` : strings.assistant.unknown, 'info', () => {
      cameraSessionRef.current?.setPaused(false);
      setAnswering(false);
    });
  }, [addEvent]);

  useEffect(() => {
    if (!driveActive || demoMode || !getSettings().voiceMarking) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    listen((audio) => void onUtterance(audio)).then(
      (stopListening) => {
        if (cancelled) stopListening();
        else stop = stopListening;
      },
      () => setLiveAnnounce(strings.voice.micFailed),
    );
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [driveActive, demoMode, onUtterance]);

  const onFix = useCallback((lat: number, lon: number, speedKmh: number | null, rawHeading: number | null) => {
    const here = { lat, lon };
    if (speedKmh !== null && speedKmh >= MIN_HEADING_KMH && rawHeading !== null && Number.isFinite(rawHeading)) {
      headingRef.current = rawHeading;
      lastFixRef.current = here;
    } else if (!lastFixRef.current) {
      lastFixRef.current = here;
    } else if (haversineM(lastFixRef.current, here) >= 10) {
      headingRef.current = bearingDeg(lastFixRef.current, here);
      lastFixRef.current = here;
    } else if (speedKmh !== null && speedKmh < MIN_HEADING_KMH) {
      headingRef.current = null;
    }
    if (phaseRef.current !== 'watching') return;
    passesRef.current.update(here, Date.now(), headingRef.current, speedKmh, hazardsRef.current);
    const alerts = alerterRef.current.check(here, headingRef.current, speedKmh, hazardsRef.current, getVehicleType());
    if (alerts.length === 0) return;
    for (const alert of alerts) showHazardAlert(alert.hazard, alert.distanceM);
    setLiveAnnounce(alerts.map(({ hazard, distanceM }) =>
      strings.drive.ahead(strings.category[hazard.category], formatDistance(distanceM))).join('. '));
  }, [showHazardAlert]);

  // confirmed hazards for spoken alerts, from the server or the last saved list
  useEffect(() => {
    if (demoMode || !backendConfigured) return;
    let active = true;
    hazardsRef.current = loadHazardCache()?.hazards ?? [];
    fetchHazardsCached()
      .then(({ hazards }) => {
        if (active) hazardsRef.current = hazards;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [demoMode]);

  const stopCamera = useCallback(() => {
    driveAliveRef.current = false;
    // ended by the person, so it is not offered again
    if (liveTripIdRef.current) clearActiveDrive();
    const last = imuOffRef.current ? null : detectorRef.current?.flush();
    if (last && liveTripIdRef.current) {
      liveEventsRef.current = pairEvents(liveEventsRef.current, tripEventFromImu(last, uuid(), getVehicleType()));
      persistCurrentTrip();
    }
    speechRef.current?.clear();
    for (const timer of alertTimersRef.current) window.clearTimeout(timer);
    alertTimersRef.current = [];
    setHazardAlerts([]);
    clipBufferRef.current?.stop();
    clipBufferRef.current = null;
    cameraSessionRef.current?.stop();
    cameraSessionRef.current = null;
    cameraActiveRef.current = false;
    if (motionListenerRef.current) {
      window.removeEventListener('devicemotion', motionListenerRef.current);
      motionListenerRef.current = null;
    }
    if (orientationListenerRef.current) {
      window.removeEventListener('deviceorientation', orientationListenerRef.current);
      orientationListenerRef.current = null;
    }
    if (locationWatchRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(locationWatchRef.current);
      locationWatchRef.current = null;
    }
    wakeLockRef.current?.();
    wakeLockRef.current = null;
    setCameraStarted(false);
    setDriveActive(false);
    setCameraStarting(false);
  }, [persistCurrentTrip]);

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
      const location = currentLocationRef.current;
      const settings = getSettings();
      const event: TripEvent = {
        id: uuid(),
        kind: 'camera',
        accuracy_m: location ? accuracyRef.current : null,
        heading: headingRef.current,
        speed_kmh: speedRef.current,
        category: current.category,
        shape: current.category === 'pothole' ? 'pothole' : 'spike',
        lane: current.lane ?? 'unknown',
        severity: 'medium',
        severity_score: current.confidence * 100,
        recorded_at: new Date().toISOString(),
        lat: location?.lat ?? 0,
        lon: location?.lon ?? 0,
        location_known: location !== null,
        imu_samples: [...motionSamplesRef.current],
        model_class: current.category,
        model_conf: current.confidence,
        detection_box: {
          x: current.box.x,
          y: current.box.y,
          w: current.box.width,
          h: current.box.height,
        },
        size_band:
          current.category === 'pothole'
            ? estimatePotholeSize({
                box: current.box,
                mountHeightCm: settings.mountHeightCm,
                cameraFovDeg: settings.cameraFovDeg,
                tiltDownDeg: tiltRef.current,
              }).band
            : undefined,
        keep: true,
        lighting: lightingRef.current,
      };
      const eventId = addEvent(event);
      if (settings.sharePhotos && event.detection_box) {
        // Blurred outside the hazard right away; the sharp frame is never stored (issue #6).
        void blurVideoFrame(videoRef.current, event.detection_box)
          .then((photo) => (photo ? savePhoto({ eventId, ...photo }) : undefined))
          .catch(() => undefined);
      }
      setLiveAnnounce(strings.drive.aheadUnmeasured(strings.category[current.category]));
    }
    hadDetectionRef.current = Boolean(current);
  }, [demoMode, addEvent]);

  useEffect(() => {
    if (forced) setPhase(forced);
  }, [forced]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  // laptops have no motion sensor, so the labeled web demo replays a sample trace
  useEffect(() => {
    if (!simulatedData || motionAvailable || phase !== 'watching') return;
    let i = 0;
    const timer = window.setInterval(() => {
      const next = liveTrace[i++ % liveTrace.length];
      setMotionSamples((prev) => [...prev.slice(-63), next]);
    }, 80);
    return () => window.clearInterval(timer);
  }, [motionAvailable, phase]);

  useEffect(() => {
    if (phase !== 'calibrating') return;
    setCalibratePct(0);
    const start = performance.now();
    let id = 0;
    const tick = (now: number) => {
      const pct = Math.min(100, ((now - start) / CALIBRATE_MS) * 100);
      setCalibratePct(pct);
      if (pct >= 100) {
        if (!forced) {
          setPhase('watching');
          // replaces the hold still message, which screen readers could still find
          setLiveAnnounce(strings.drive.watching);
        }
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
    setLiveAnnounce((text) => (text === strings.drive.holdProgress ? '' : text));
  }, []);

  const cancelPassengerHold = useCallback(() => {
    if (passengerTimer.current !== null) window.clearTimeout(passengerTimer.current);
    passengerTimer.current = null;
    setPassengerHolding(false);
  }, []);

  const startPassengerHold = () => {
    cancelPassengerHold();
    setPassengerHolding(true);
    passengerTimer.current = window.setTimeout(() => {
      passengerTimer.current = null;
      setPassengerHolding(false);
      setPassenger(true);
      setLiveAnnounce(strings.drive.passengerUnlocked);
    }, PASSENGER_HOLD_MS);
  };

  useEffect(() => cancelPassengerHold, [cancelPassengerHold]);

  const finishHold = useCallback(() => {
    clearHold();
    cancelPassengerHold();
    setPassenger(false);
    if (!demoMode) persistCurrentTrip();
    stopCamera();
    setLiveAnnounce(strings.drive.summaryTitle);
    setPhase('summary');
  }, [cancelPassengerHold, clearHold, demoMode, persistCurrentTrip, stopCamera]);

  const startDrive = async (resume?: Trip) => {
    setPassenger(false);
    setCameraError(false);
    setDetectionStopped(false);
    setMissingSensors([]);
    setWakeLockNotice(false);
    if (demoMode) {
      setPhase('calibrating');
      setLiveAnnounce(strings.drive.calibrating);
      return;
    }

    const pocketModeAtStart = getSettings().pocketMode;
    const video = videoRef.current;
    if (!pocketModeAtStart && (!video || !navigator.mediaDevices?.getUserMedia)) {
      setCameraError(true);
      return;
    }

    driveAliveRef.current = true;
    cameraActiveRef.current = false;
    cameraUsedRef.current = false;
    setCameraStarting(true);
    const motionPermission = requestMotionAccess();
    try {
      let session: DriveCameraSession | null = null;
      if (!pocketModeAtStart) {
        const cameraVideo = videoRef.current;
        if (!cameraVideo) throw new Error('Camera preview is unavailable');
        session = await startDriveCamera(
          cameraVideo,
          onCameraDetections,
          () => {
            if (driveAliveRef.current) {
              cameraActiveRef.current = false;
              setCameraStarted(false);
              // a session exists only once the camera started, so this is a failure mid-drive
              if (session) setDetectionStopped(true);
              else setCameraError(true);
              clipBufferRef.current?.stop();
              clipBufferRef.current = null;
              cameraSessionRef.current?.stop();
              cameraSessionRef.current = null;
            }
          },
          (early) => {
            if (!driveAliveRef.current) {
              early.stop();
              return;
            }
            cameraSessionRef.current = early;
            cameraActiveRef.current = true;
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
                  if (getSettings().spokenAlerts) window.speechSynthesis?.speak(makeSpeechUtterance(driveQualityStrings.lowLightSpoken));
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
      }
      if (!driveAliveRef.current) {
        session?.stop();
        cameraSessionRef.current = null;
        cameraActiveRef.current = false;
        return;
      }
      clipBufferRef.current?.stop();
      if (session) {
        cameraSessionRef.current = session;
        cameraActiveRef.current = true;
        cameraUsedRef.current = true;
        clipBufferRef.current = startEventClipBuffer(session.stream);
      } else {
        cameraSessionRef.current = null;
        cameraActiveRef.current = false;
        clipBufferRef.current = null;
      }
      setCameraStarted(session !== null);
      setDriveActive(true);
      // a drive needs the camera model, the language model would only take its memory
      releaseModel('chat', true);
      startedAtRef.current = resume ? Date.parse(resume.started_at) : Date.now();
      liveTripIdRef.current = resume?.id ?? globalThis.crypto?.randomUUID?.() ?? `trip-${startedAtRef.current}`;
      distanceRef.current = resume?.distance_m ?? 0;
      tripDistanceRef.current.reset();
      segmentMRef.current = { ...resume?.segment_m };
      priorPassesRef.current = resume?.hazard_passes ?? [];
      lightingRef.current = 'good';
      setLighting('good');
      mountCountRef.current = 0;
      setMountIssue(null);
      liveEventsRef.current = [...(resume?.events ?? [])];
      motionSamplesRef.current = [];
      currentLocationRef.current = null;
      hadDetectionRef.current = false;
      setLiveEventCount(liveEventsRef.current.length);
      setIncidentCount(0);
      accuracyRef.current = null;
      speedRef.current = null;
      hardHitRef.current = new HardHitDetector({ thresholdG: getVehicleProfile().reportFromG });
      detectorRef.current = new ImuDetector({}, Date.now());
      motionStartRef.current = null;
      imuOffRef.current = false;
      setImuTooSlow(false);
      headingRef.current = null;
      lastFixRef.current = null;
      alerterRef.current.reset();
      passesRef.current.reset();
      setMotionSamples([]);
      setCameraDetection(null);
      setMotionAvailable(false);

      void motionPermission.then((motionGranted) => {
        if (!driveAliveRef.current) return;
        setMotionAvailable(motionGranted);
        if (!motionGranted) {
          markSensorMissing('motion');
          return;
        }
        const listener = (event: DeviceMotionEvent) => {
          if (!driveAliveRef.current) return;
          const acceleration = event.accelerationIncludingGravity;
          const value = acceleration?.z;
          if (typeof value !== 'number' || !Number.isFinite(value)) return;
          if (
            phaseRef.current === 'watching' &&
            typeof acceleration?.x === 'number' &&
            typeof acceleration?.y === 'number'
          ) {
            const hit = hardHitRef.current?.push(
              event.timeStamp / 1000,
              totalG(acceleration.x, acceleration.y, value),
              speedRef.current,
            );
            if (hit) recordIncident(hit.peakOver1g, hit.troughOver1g, hit.shape);
          }
          const detector = detectorRef.current;
          if (
            detector &&
            !imuOffRef.current &&
            typeof acceleration?.x === 'number' &&
            typeof acceleration?.y === 'number'
          ) {
            const t = (event.timeStamp - (motionStartRef.current ??= event.timeStamp)) / 1000;
            const rate = event.rotationRate;
            const location = currentLocationRef.current;
            const imuEvent = detector.push({
              t,
              a: [acceleration.x / 9.80665, acceleration.y / 9.80665, value / 9.80665],
              w: [rate?.beta ?? 0, rate?.gamma ?? 0, rate?.alpha ?? 0],
              speedKmh: speedRef.current,
              lat: location?.lat,
              lon: location?.lon,
              accuracyM: location ? accuracyRef.current ?? undefined : undefined,
              heading: headingRef.current,
            });
            if (t >= MOTION_CHECK_S && detector.sampleHz < MIN_MOTION_HZ) {
              imuOffRef.current = true;
              setImuTooSlow(true);
            } else if (imuEvent && phaseRef.current === 'watching' && liveTripIdRef.current) {
              addEvent(tripEventFromImu(imuEvent, uuid(), getVehicleType()));
              setLiveAnnounce(strings.drive.jolt(imuEvent.shape));
            }
          }
          const samples = [...motionSamplesRef.current.slice(-63), value / 9.80665];
          motionSamplesRef.current = samples;
          // the sensor reports 60 times a second and the graph only needs a tenth of that
          if (event.timeStamp - traceShownRef.current >= TRACE_EVERY_MS) {
            traceShownRef.current = event.timeStamp;
            setMotionSamples(samples);
          }
        };
        motionListenerRef.current = listener;
        window.addEventListener('devicemotion', listener);

        tiltRef.current = undefined;
        const onOrientation = (event: DeviceOrientationEvent) => {
          if (event.beta === null || event.gamma === null) return;
          tiltRef.current = cameraTiltDownDeg(event.beta, event.gamma);
        };
        orientationListenerRef.current = onOrientation;
        window.addEventListener('deviceorientation', onOrientation);
        if (!driveAliveRef.current) {
          window.removeEventListener('devicemotion', listener);
          motionListenerRef.current = null;
          window.removeEventListener('deviceorientation', onOrientation);
          orientationListenerRef.current = null;
        }
      });

      if (navigator.geolocation) {
        // the watch keeps trying, so a slow or failed first fix does not cost the whole drive
        locationWatchRef.current = navigator.geolocation.watchPosition(
          (next) => {
            if (!driveAliveRef.current) return;
            const point = { lat: next.coords.latitude, lon: next.coords.longitude };
            if (!currentLocationRef.current) {
              setMissingSensors((missing) => missing.filter((sensor) => sensor !== 'location'));
            }
            currentLocationRef.current = point;
            accuracyRef.current = next.coords.accuracy;
            speedRef.current = next.coords.speed == null ? null : next.coords.speed * 3.6;
            const step = tripDistanceRef.current.step(point, next.coords.accuracy, speedRef.current);
            if (step > 0) {
              distanceRef.current += step;
              addSegmentDistance(segmentMRef.current, point.lat, point.lon, step);
            }
            onFix(next.coords.latitude, next.coords.longitude, speedRef.current, next.coords.heading);
          },
          () => {
            if (!driveAliveRef.current) return;
            speedRef.current = null;
            if (!currentLocationRef.current) markSensorMissing('location');
          },
          { enableHighAccuracy: true, maximumAge: 2_000, timeout: 10_000 },
        );
      } else if (driveAliveRef.current) {
        markSensorMissing('location');
      }

      if (!driveAliveRef.current) return;

      try {
        const letScreenSleep = await keepScreenOn();
        if (!driveAliveRef.current) {
          letScreenSleep();
          return;
        }
        wakeLockRef.current = letScreenSleep;
      } catch {
        if (driveAliveRef.current) setWakeLockNotice(true);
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
      if (e.code !== 'Space' || (phase !== 'watching' && phase !== 'paused')) return;
      // a focused button keeps its own Space press, except the one that is held to stop
      const button = e.target instanceof Element ? e.target.closest('button, a') : null;
      if (button && (passenger || !button.classList.contains('hold-stop'))) return;
      e.preventDefault();
      if (e.repeat) return;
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
  }, [phase, passenger, startHold, clearHold]);

  const closeDrive = () => {
    if (!demoMode) persistCurrentTrip();
    stopCamera();
    navigate('/map');
  };

  if (isLoading(demo)) {
    return (
      <div className="screen drive-screen">
        <div className="drive-body">
          <PageTitle className="sr-only">{strings.tabs.drive}</PageTitle>
          <Skeleton rows={5} />
        </div>
      </div>
    );
  }

  if (isError(demo)) {
    return (
      <div className="screen drive-screen">
        <div className="drive-body">
          <PageTitle className="sr-only">{strings.tabs.drive}</PageTitle>
          <button
            type="button"
            className="icon-btn drive-close"
            aria-label={strings.drive.closeDrive}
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
          <PageTitle className="sr-only">{strings.tabs.drive}</PageTitle>
          <button
            type="button"
            className="icon-btn drive-close"
            aria-label={strings.drive.closeDrive}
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
    <div className={`screen drive-screen drive-screen--${phase}`}>
      <div className="drive-body">
        <PageTitle className="sr-only">{strings.tabs.drive}</PageTitle>
        {/* first, so it stays in the same corner in every phase */}
        {demoMode || passenger || (phase !== 'watching' && phase !== 'paused') ? (
          <button
            type="button"
            className="icon-btn drive-close"
            aria-label={strings.drive.closeDrive}
            onClick={closeDrive}
          >
            <Icon name="close" />
          </button>
        ) : null}
        <div className="drive-view">
        <div className={`drive-camera-frame${cameraStarted ? ' is-active' : ''}`}>
          <div className="drive-camera-layer">
          <video
            onLoadedMetadata={(e) => {
              const { videoWidth, videoHeight, parentElement } = e.currentTarget;
              // the layer keeps the video's shape so detection boxes line up after cropping
              if (videoHeight) parentElement?.style.setProperty('--ar', String(videoWidth / videoHeight));
            }}
            ref={videoRef}
            className="drive-camera-preview"
            muted
            playsInline
            aria-label={cameraStarted ? strings.drive.cameraPreview : undefined}
            aria-hidden={!cameraStarted}
          />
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
        </div>
          {phase === 'watching' || phase === 'paused' ? (
            <div className={`hazard-zone${passenger ? '' : ' hazard-zone--locked'}`}>
              {!demoMode && hazardAlerts.length > 0 ? hazardAlerts.map((hazardAlert) => (
                <AlertPill
                  key={hazardAlert.seq}
                  autoExpandSignal={hazardAlert.seq}
                  title={strings.drive.ahead(
                    strings.category[hazardAlert.hazard.category],
                    severityLabel(hazardAlert.hazard.severity),
                  )}
                  distance={formatDistance(hazardAlert.distanceM)}
                  lane={hazardAlert.hazard.lane ? strings.incident.lanes[hazardAlert.hazard.lane] : strings.drive.unknownValue}
                  distanceLabel={strings.drive.distanceLabel}
                  laneLabel={strings.drive.laneLabel}
                  expandLabel={strings.drive.showAlertDetails}
                  collapseLabel={strings.drive.hideAlertDetails}
                />
              )) : alertShown ? (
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
          ) : null}
        </div>
        <div className="sr-only" aria-live="polite">
          {liveAnnounce}
        </div>

        <div className="drive-notices">
        {isOffline(demo) ? (
          <Banner variant="offline">
            <strong>{strings.drive.offlineTitle}</strong>
            <div>{strings.drive.offlineBody}</div>
          </Banner>
        ) : null}
        {!demoMode && pocketMode && phase !== 'summary' ? (
          <Banner variant="info">
            <strong>{strings.settings.pocketMode}</strong>
            <div>{strings.drive.pocketModeNotice}</div>
          </Banner>
        ) : null}
        {detectionStopped ? (
          <Banner variant="error">
            <strong>{strings.drive.detectionStoppedTitle}</strong>
            <div>{strings.drive.detectionStoppedBody}</div>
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
        {raining ? (
          <Banner variant="info">
            <strong>{strings.weather.rainTitle}</strong>
            <div>{strings.weather.rainBody}</div>
          </Banner>
        ) : null}
        {imuTooSlow ? (
          <Banner variant="info">
            <strong>{strings.drive.imuSlowTitle}</strong>
            <div>{pocketMode ? strings.drive.imuSlowPocketBody : strings.drive.imuSlowBody}</div>
          </Banner>
        ) : null}
        {wakeLockNotice ? (
          <Banner variant="info">
            <strong>{strings.drive.wakeLockNoticeTitle}</strong>
            <div>{strings.drive.wakeLockNoticeBody}</div>
          </Banner>
        ) : null}

        </div>
        {dimmed ? (
          <div className="drive-dim" role="presentation" aria-hidden="true" />
        ) : null}
        {phase === 'ready' ? (
          <>
            <h2 className="drive-status">{interrupted ? strings.drive.interruptedTitle : strings.drive.readyTitle}</h2>
            <p className="drive-ready__body">{interrupted ? strings.drive.interruptedBody : strings.drive.readyBody}</p>
            <div className="drive-ready__actions">
              {interrupted ? (
                <Button variant="secondary" loading={cameraStarting} onClick={() => void startDrive(interrupted)}>
                  {strings.drive.resume}
                </Button>
              ) : null}
              <Button
                variant={interrupted ? 'plain' : 'secondary'}
                loading={cameraStarting}
                onClick={() => void startDrive()}
              >
                {interrupted ? strings.drive.startNew : strings.drive.start}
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
            <h2 className="sr-only">
              {phase === 'paused' ? strings.drive.paused : strings.drive.watching}
            </h2>

            {answering ? <p className="drive-passenger-note" role="status">{strings.voice.answering}</p> : null}

            <div className="drive-trace">
              <Trace
                samples={demoMode ? liveTrace : motionSamples}
                height={140}
                label={strings.drive.traceTitle}
              />
            </div>

            <div className="drive-actions">
              {passenger ? (
                <>
                  <p className="drive-passenger-note">{strings.drive.passengerUnlocked}</p>
                  <button type="button" className="hold-stop" onClick={finishHold}>
                    <span className="hold-stop__label">{strings.drive.stopTrip}</span>
                  </button>
                </>
              ) : (
                <>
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
                  <button
                    type="button"
                    className="passenger-hold"
                    onPointerDown={startPassengerHold}
                    onPointerUp={cancelPassengerHold}
                    onPointerLeave={cancelPassengerHold}
                    onPointerCancel={cancelPassengerHold}
                    onKeyDown={(e) => {
                      if (e.key !== ' ' && e.key !== 'Enter') return;
                      // keep Space from also starting the stop hold
                      e.preventDefault();
                      e.stopPropagation();
                      if (!e.repeat) startPassengerHold();
                    }}
                    onKeyUp={cancelPassengerHold}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    <span
                      className={`passenger-hold__fill${passengerHolding ? ' passenger-hold__fill--on' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="passenger-hold__label">{strings.drive.passengerHold}</span>
                  </button>
                </>
              )}
            </div>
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
                {!demoMode && incidentCount > 0 ? (
                  <Row
                    title={strings.incident.savedAfterTrip(incidentCount)}
                    to="/reports/incidents"
                    chevron
                  />
                ) : null}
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
