import type { Vehicle } from '../../data/types';
import { isVehicle } from './vehicle';
import { gpsCsv, imuCsv, marksCsv, runFromCsv, type RecordedRun } from './run';
import { makeZip, readZip } from './zip';

/** One ZIP per run, as runNNN/imu.csv, gps.csv, marks.csv and run.json (spec 17.1). */
export function runZip(run: RecordedRun): Uint8Array {
  const encoder = new TextEncoder();
  const meta = { name: run.name, vehicle: run.vehicle, startedAt: run.startedAt, durationS: run.durationS };
  return makeZip([
    { name: `${run.name}/imu.csv`, data: encoder.encode(imuCsv(run)) },
    { name: `${run.name}/gps.csv`, data: encoder.encode(gpsCsv(run)) },
    { name: `${run.name}/marks.csv`, data: encoder.encode(marksCsv(run)) },
    { name: `${run.name}/run.json`, data: encoder.encode(JSON.stringify(meta, null, 2)) },
  ]);
}

const base = (path: string) => path.split('/').pop()!.toLowerCase();

/**
 * Opens a run the user picked: an exported ZIP, or the CSV files of one run
 * picked together. Throws with a plain message when the files are not a run.
 */
export async function runFromFiles(files: File[], id: string, fallbackName: string): Promise<RecordedRun> {
  const texts = new Map<string, string>();
  const decoder = new TextDecoder();
  let folder = '';
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (file.name.toLowerCase().endsWith('.zip')) {
      for (const entry of await readZip(bytes)) {
        texts.set(base(entry.name), decoder.decode(entry.data));
        folder ||= entry.name.includes('/') ? entry.name.split('/').slice(-2, -1)[0]! : '';
      }
    } else {
      texts.set(base(file.name), decoder.decode(bytes));
    }
  }
  const imu = texts.get('imu.csv');
  if (!imu) throw new Error('No imu.csv found. Pick an exported run ZIP or its CSV files.');
  let meta: { name?: string; vehicle?: Vehicle; startedAt?: string } = {};
  try {
    const parsed = JSON.parse(texts.get('run.json') ?? '{}') as Record<string, unknown>;
    meta = {
      name: typeof parsed.name === 'string' ? parsed.name : undefined,
      vehicle: isVehicle(parsed.vehicle) ? parsed.vehicle : undefined,
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : undefined,
    };
  } catch {
    // run.json is optional
  }
  return runFromCsv(
    { imu, gps: texts.get('gps.csv'), marks: texts.get('marks.csv') },
    { id, name: meta.name ?? (folder || fallbackName), vehicle: meta.vehicle, startedAt: meta.startedAt },
  );
}
