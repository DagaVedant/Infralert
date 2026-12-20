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
import { liveTrace, trips } from '../data/mock';
import type { Trip, TripEvent } from '../data/types';
import type { DemoState } from '../lib/demoState';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { formatDistance, formatDuration } from '../lib/format';
import { distanceBetweenM } from '../lib/smoothness';
import { saveLocalTrip } from '../lib/localDriveTrips';
import { addSegmentDistance } from '../lib/roadSegments';
import { getVehicleProfile, getVehicleType } from '../lib/vehicleProfile';
import { HardHitDetector, totalG } from '../lib/hardHit';
import { newIncidentId, saveIncident } from '../lib/incidentReports';
import { ImuDetector } from '../../../packages/core/detector.ts';
import { pairEvents, tripEventFromImu } from '../lib/driveEvents';
import { bearingDeg, haversineM } from '../lib/geo';
import { fetchHazardsCached, loadHazardCache } from '../lib/hazardCache';
import { HazardAlerter } from '../lib/navigation/hazardAlerts';
import { useRainWarning } from '../lib/weather';
import { SpeechQueue, makeSpeechUtterance } from '../lib/navigation/speech';
import { spokenMeters } from '../lib/navigation/format';
import { getSettings } from '../lib/settings';
import { backendConfigured } from '../lib/backend';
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
const CALIBRATE_MS = 2000;
const AHEAD_M = 80;
const DIM_AFTER_MS = 20_000;

type Phase = 'ready' | 'calibrating' | 'watching' | 'paused' | 'summary';

const INCIDENT_PHOTO_WIDTH = 480;
/** Spec 7.1: fewer than 30 motion samples a second for 3 s turns the IMU off. */
const MIN_MOTION_HZ = 30;
const MOTION_CHECK_S = 3;
/** GPS course is noise below this speed (spec 7.2). */
const MIN_HEADING_KMH = 5;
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
  distanceM: number,
  mountShifts = 0,
  segmentM: Record<string, number> = {},
): Trip {
  return {
    id,
    started_at: new Date(startedAt).toISOString(),
    vehicle: 'car',
    vehicle_type: getVehicleType(),
    imu_active: motionActive,
    camera_active: true,
    mount_shifts: mountShifts,
    paused_s: 0,
    duration_s: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
    events: [...events],
    passes: 0,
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
  const [incidentCount, setIncidentCount] = useState(0);
  const [imuTooSlow, setImuTooSlow] = useState(false);
  const [hazardAlert, setHazardAlert] = useState<{ hazard: Hazard; distanceM: number; seq: number } | null>(null);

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
  const segmentMRef = useRef<Record<string, number>>({});
  const accuracyRef = useRef<number | null>(null);
  const hardHitRef = useRef<HardHitDetector | null>(null);
  const detectorRef = useRef<ImuDetector | null>(null);
  const motionStartRef = useRef<number | null>(null);
  const imuOffRef = useRef(false);
  const headingRef = useRef<number | null>(null);
  const lastFixRef = useRef<{ lat: number; lon: number } | null>(null);
  const alerterRef = useRef(new HazardAlerter());
  const speechRef = useRef<SpeechQueue | null>(null);
  const hazardsRef = useRef<Hazard[]>([]);
  const raining = useRainWarning(() => currentLocationRef.current, !demoMode);
  const alertTimerRef = useRef<number | null>(null);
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
          motionAvailable && !imuOffRef.current,
          distanceRef.current,
          detectorRef.current?.gravity.mountShifts ?? 0,
          segmentMRef.current,
        ),
      );
    } catch {
      setCameraError(true);
    }
  }, [motionAvailable]);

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
        photo: grabFrame(videoRef.current),
      });
      setIncidentCount((n) => n + 1);
    } catch {
      // storage is full: the drive keeps going without the report
    }
  }, []);

  const addEvent = useCallback((event: TripEvent) => {
    const before = liveEventsRef.current.length;
    liveEventsRef.current = pairEvents(liveEventsRef.current, event);
    setLiveEventCount(liveEventsRef.current.length);
    persistCurrentTrip();
    if (liveEventsRef.current.length > before) {
      clipBufferRef.current?.capture(
        event.id,
        () => undefined,
        () => setCameraError(true),
      );
    }
  }, [persistCurrentTrip]);

  const showHazardAlert = useCallback((hazard: Hazard, distanceM: number) => {
    alertSeqRef.current += 1;
    setHazardAlert({ hazard, distanceM, seq: alertSeqRef.current });
    const text = strings.drive.ahead(strings.category[hazard.category], formatDistance(distanceM));
    setLiveAnnounce(text);
    if (getSettings().spokenAlerts) {
      speechRef.current ??= new SpeechQueue();
      speechRef.current.say(
        strings.drive.aheadSpoken(strings.category[hazard.category], spokenMeters(distanceM)),
        'hazard',
      );
    }
    if (alertTimerRef.current !== null) window.clearTimeout(alertTimerRef.current);
    alertTimerRef.current = window.setTimeout(() => setHazardAlert(null), HAZARD_ALERT_MS);
  }, []);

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
    const alerts = alerterRef.current.check(here, headingRef.current, speedKmh, hazardsRef.current, getVehicleType());
    if (alerts[0]) showHazardAlert(alerts[0].hazard, alerts[0].distanceM);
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
    const last = imuOffRef.current ? null : detectorRef.current?.flush();
    if (last && liveTripIdRef.current) {
      liveEventsRef.current = pairEvents(liveEventsRef.current, tripEventFromImu(last, uuid(), getVehicleType()));
      persistCurrentTrip();
    }
    speechRef.current?.clear();
    if (alertTimerRef.current !== null) window.clearTimeout(alertTimerRef.current);
    alertTimerRef.current = null;
    setHazardAlert(null);
    clipBufferRef.current?.stop();
    clipBufferRef.current = null;
    cameraSessionRef.current?.stop();
    cameraSessionRef.current = null;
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
    const wakeLock = wakeLockRef.current;
    wakeLockRef.current = null;
    if (wakeLock) void wakeLock.release().catch(() => undefined);
    setCameraStarted(false);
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
      const eventId = uuid();
      const location = currentLocationRef.current;
      const settings = getSettings();
      const event: TripEvent = {
        id: eventId,
        kind: 'camera',
        accuracy_m: location ? accuracyRef.current : null,
        heading: headingRef.current,
        speed_kmh: speedRef.current,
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
      addEvent(event);
      if (settings.sharePhotos && event.detection_box) {
        // Blurred outside the hazard right away; the sharp frame is never stored (issue #6).
        void blurVideoFrame(videoRef.current, event.detection_box)
          .then((photo) => (photo ? savePhoto({ eventId, ...photo }) : undefined))
          .catch(() => undefined);
      }
      setLiveAnnounce(strings.drive.ahead(strings.category[current.category], formatDistance(0)));
    }
    hadDetectionRef.current = Boolean(current);
  }, [demoMode, addEvent]);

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
    setLiveAnnounce(strings.drive.holdDone);
    setPhase('summary');
  }, [cancelPassengerHold, clearHold, demoMode, persistCurrentTrip, stopCamera]);

  const startDrive = async () => {
    setPassenger(false);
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
                window.speechSynthesis?.speak(makeSpeechUtterance(driveQualityStrings.lowLightSpoken));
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
      segmentMRef.current = {};
      lightingRef.current = 'good';
      setLighting('good');
      mountCountRef.current = 0;
      setMountIssue(null);
      liveEventsRef.current = [];
      motionSamplesRef.current = [];
      currentLocationRef.current = null;
      hadDetectionRef.current = false;
      setLiveEventCount(0);
      setIncidentCount(0);
      accuracyRef.current = null;
      speedRef.current = null;
      hardHitRef.current = new HardHitDetector({ thresholdG: getVehicleProfile().reportFromG });
      detectorRef.current = new ImuDetector({}, startedAtRef.current);
      motionStartRef.current = null;
      imuOffRef.current = false;
      setImuTooSlow(false);
      headingRef.current = null;
      lastFixRef.current = null;
      alerterRef.current.reset();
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
          setMotionSamples(samples);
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
        navigator.geolocation.getCurrentPosition(
          (position) => {
            if (!driveAliveRef.current) return;
            currentLocationRef.current = {
              lat: position.coords.latitude,
              lon: position.coords.longitude,
            };
            accuracyRef.current = position.coords.accuracy;
            setLocationAvailable(true);
            locationWatchRef.current = navigator.geolocation.watchPosition(
              (next) => {
                if (!driveAliveRef.current) return;
                const point = { lat: next.coords.latitude, lon: next.coords.longitude };
                const prev = currentLocationRef.current;
                if (prev) {
                  const step = distanceBetweenM(prev, point);
                  if (step < 500) {
                    distanceRef.current += step;
                    addSegmentDistance(segmentMRef.current, point.lat, point.lon, step);
                  }
                }
                currentLocationRef.current = point;
                accuracyRef.current = next.coords.accuracy;
                speedRef.current = next.coords.speed == null ? null : next.coords.speed * 3.6;
                setCurrentSpeedKmh(speedRef.current);
                onFix(next.coords.latitude, next.coords.longitude, speedRef.current, next.coords.heading);
              },
              () => {
                if (!driveAliveRef.current) return;
                speedRef.current = null;
                setCurrentSpeedKmh(null);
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
        {raining ? (
          <Banner variant="info">
            <strong>{strings.weather.rainTitle}</strong>
            <div>{strings.weather.rainBody}</div>
          </Banner>
        ) : null}
        {imuTooSlow ? (
          <Banner variant="info">
            <strong>{strings.drive.imuSlowTitle}</strong>
            <div>{strings.drive.imuSlowBody}</div>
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

            <div className={`hazard-zone${passenger ? '' : ' hazard-zone--locked'}`}>
              {!demoMode && hazardAlert ? (
                <AlertPill
                  autoExpandSignal={hazardAlert.seq}
                  title={strings.drive.ahead(
                    strings.category[hazardAlert.hazard.category],
                    severityLabel(hazardAlert.hazard.severity),
                  )}
                  distance={formatDistance(hazardAlert.distanceM)}
                  lane={strings.drive.unknownValue}
                  distanceLabel={strings.drive.distanceLabel}
                  laneLabel={strings.drive.laneLabel}
                  expandLabel={strings.drive.showAlertDetails}
                  collapseLabel={strings.drive.hideAlertDetails}
                />
              ) : alertShown ? (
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
