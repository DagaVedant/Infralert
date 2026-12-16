import { useCallback, useEffect, useRef, useState } from 'react';
import type { Vehicle } from '../../data/types';
import { uuid } from '../uuid';
import { requestMotionAccess } from '../vision/driveCamera';
import type { GpsRow, ImuRow, MarkLabel, RecordedRun, RunMark } from './run';

const G = 9.80665;

export type RecorderStatus = 'idle' | 'starting' | 'recording' | 'stopped' | 'motion_off';

/**
 * Records the raw phone streams for recorder mode (spec 17.1): motion at the
 * phone's own rate, every GPS fix, and marks. Nothing leaves the phone.
 */
export function useRunRecorder() {
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [sampleHz, setSampleHz] = useState<number | null>(null);
  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [marks, setMarks] = useState<RunMark[]>([]);
  const imuRef = useRef<ImuRow[]>([]);
  const gpsRef = useRef<GpsRow[]>([]);
  const marksRef = useRef<RunMark[]>([]);
  const t0Ref = useRef<number | null>(null);
  const startedAtRef = useRef<string>('');
  const vehicleRef = useRef<Vehicle>('car');
  const stopRef = useRef<(() => void) | null>(null);

  const now = () => (t0Ref.current === null ? 0 : (performance.now() - t0Ref.current) / 1000);

  const start = useCallback(async (vehicle: Vehicle) => {
    stopRef.current?.();
    setStatus('starting');
    const granted = await requestMotionAccess();
    if (!granted) {
      setStatus('motion_off');
      return;
    }
    imuRef.current = [];
    gpsRef.current = [];
    marksRef.current = [];
    setMarks([]);
    setElapsed(0);
    setSampleHz(null);
    setAccuracyM(null);
    vehicleRef.current = vehicle;
    startedAtRef.current = new Date().toISOString();
    t0Ref.current = performance.now();

    const onMotion = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      if (typeof a?.x !== 'number' || typeof a.y !== 'number' || typeof a.z !== 'number') return;
      const r = event.rotationRate;
      imuRef.current.push([now(), a.x / G, a.y / G, a.z / G, r?.beta ?? 0, r?.gamma ?? 0, r?.alpha ?? 0]);
    };
    window.addEventListener('devicemotion', onMotion);

    let watchId: number | null = null;
    if (navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(
        ({ coords }) => {
          gpsRef.current.push([
            now(),
            coords.latitude,
            coords.longitude,
            Number.isFinite(coords.accuracy) ? coords.accuracy : null,
            coords.speed === null || !Number.isFinite(coords.speed) ? null : coords.speed * 3.6,
            coords.heading === null || !Number.isFinite(coords.heading) ? null : coords.heading,
          ]);
          setAccuracyM(coords.accuracy);
        },
        () => setAccuracyM(null),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
      );
    }

    const timer = window.setInterval(() => {
      const t = now();
      setElapsed(t);
      const recent = imuRef.current.filter((row) => row[0] >= t - 1).length;
      setSampleHz(recent);
    }, 250);

    stopRef.current = () => {
      window.removeEventListener('devicemotion', onMotion);
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      window.clearInterval(timer);
      stopRef.current = null;
    };
    setStatus('recording');
  }, []);

  const addMark = useCallback((label: MarkLabel) => {
    if (t0Ref.current === null || !stopRef.current) return;
    const mark = { t: Number(now().toFixed(3)), label };
    marksRef.current = [...marksRef.current, mark];
    setMarks(marksRef.current);
  }, []);

  /** Stops and returns the run, or null when no motion was captured. */
  const stop = useCallback((name: string): RecordedRun | null => {
    stopRef.current?.();
    setStatus('stopped');
    const imu = imuRef.current;
    if (imu.length < 2) return null;
    return {
      id: uuid(),
      name,
      vehicle: vehicleRef.current,
      startedAt: startedAtRef.current,
      durationS: imu[imu.length - 1]![0] - imu[0]![0],
      imu,
      gps: gpsRef.current,
      marks: marksRef.current,
    };
  }, []);

  useEffect(() => () => stopRef.current?.(), []);

  return { status, elapsed, sampleHz, accuracyM, marks, start, stop, addMark };
}
