import type { Vehicle } from '../../data/types';

/** A recorded run (spec 17.1): raw motion, GPS and marks, kept for replay and export. */
export type MarkLabel = 'mark' | 'pothole' | 'rock' | 'speedbump' | 'rail' | 'manhole' | 'crack' | 'nothing';

export const MARK_LABELS: MarkLabel[] = ['pothole', 'rock', 'speedbump', 'rail', 'manhole', 'crack', 'nothing', 'mark'];

export type RunMark = { t: number; label: MarkLabel };

/** t, ax_g, ay_g, az_g, gx_dps, gy_dps, gz_dps */
export type ImuRow = [number, number, number, number, number, number, number];

/** t, lat, lon, accuracy_m, speed_kmh, heading */
export type GpsRow = [number, number, number, number | null, number | null, number | null];

export type RecordedRun = {
  id: string;
  /** run001, run002 ... as in the export folder name */
  name: string;
  vehicle: Vehicle;
  startedAt: string;
  durationS: number;
  imu: ImuRow[];
  gps: GpsRow[];
  marks: RunMark[];
};

export const IMU_HEADER = 't,ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps';
export const GPS_HEADER = 't,lat,lon,accuracy_m,speed_kmh,heading';
export const MARKS_HEADER = 't,label';

const cell = (value: number | null, digits: number) => (value === null ? '' : String(Number(value.toFixed(digits))));

export function imuCsv(run: RecordedRun): string {
  return [IMU_HEADER, ...run.imu.map((row) => row.map((v, i) => cell(v, i === 0 ? 3 : 4)).join(','))].join('\n') + '\n';
}

export function gpsCsv(run: RecordedRun): string {
  const digits = [3, 6, 6, 1, 1, 0];
  return [GPS_HEADER, ...run.gps.map((row) => row.map((v, i) => cell(v, digits[i]!)).join(','))].join('\n') + '\n';
}

export function marksCsv(run: RecordedRun): string {
  return [MARKS_HEADER, ...run.marks.map((m) => `${cell(m.t, 3)},${m.label}`)].join('\n') + '\n';
}

function rows(text: string, header: string): string[][] {
  const lines = text.trim().split(/\r?\n/);
  if (lines[0]?.trim() !== header) throw new Error(`Expected the header ${header}`);
  return lines.slice(1).filter((line) => line.trim()).map((line) => line.split(','));
}

const num = (value: string | undefined): number | null => {
  if (value === undefined || value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

export function isMarkLabel(value: string): value is MarkLabel {
  return (MARK_LABELS as string[]).includes(value);
}

/** Builds a run from the CSV files of an export. imu.csv is required; gps.csv and marks.csv are optional. */
export function runFromCsv(
  files: { imu: string; gps?: string; marks?: string },
  meta: { id: string; name: string; vehicle?: Vehicle; startedAt?: string },
): RecordedRun {
  const imu = rows(files.imu, IMU_HEADER).map((r) => {
    const values = r.map((v) => num(v) ?? 0);
    if (values.length < 7) throw new Error('imu.csv rows need 7 values');
    return values.slice(0, 7) as ImuRow;
  });
  if (imu.length === 0) throw new Error('imu.csv has no samples');
  const gps = files.gps
    ? rows(files.gps, GPS_HEADER).map((r) => [num(r[0]) ?? 0, num(r[1]) ?? 0, num(r[2]) ?? 0, num(r[3]), num(r[4]), num(r[5])] as GpsRow)
    : [];
  const marks = files.marks
    ? rows(files.marks, MARKS_HEADER).map((r) => {
      const label = (r[1] ?? '').trim();
      return { t: num(r[0]) ?? 0, label: isMarkLabel(label) ? label : 'mark' };
    })
    : [];
  return {
    id: meta.id,
    name: meta.name,
    vehicle: meta.vehicle ?? 'car',
    startedAt: meta.startedAt ?? new Date().toISOString(),
    durationS: imu[imu.length - 1]![0] - imu[0]![0],
    imu,
    gps,
    marks,
  };
}

/** Rough size on the phone, for the storage cap and the runs list. */
export function runSizeBytes(run: RecordedRun): number {
  return run.imu.length * 7 * 8 + run.gps.length * 6 * 8 + run.marks.length * 24 + 200;
}

export function nextRunName(existing: string[]): string {
  const used = existing.map((name) => Number(/^run(\d+)$/.exec(name)?.[1] ?? 0));
  return `run${String(Math.max(0, ...used) + 1).padStart(3, '0')}`;
}
