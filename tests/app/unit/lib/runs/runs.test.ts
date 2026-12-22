import { describe, expect, it } from 'vitest';
import { replayEventsCsv, replayRun, replaySummary, scoreReplay } from '../../../../../app/src/lib/runs/replay';
import { gpsCsv, imuCsv, marksCsv, nextRunName, runFromCsv, type ImuRow, type RecordedRun } from '../../../../../app/src/lib/runs/run';
import { runFromFiles, runZip } from '../../../../../app/src/lib/runs/runFiles';
import { getRun, listRuns, saveRun } from '../../../../../app/src/lib/runs/runStore';
import { makeZip, readZip } from '../../../../../app/src/lib/runs/zip';

const HZ = 60;

// drop then rebound (pothole) at 5 s and 15 s, a rise then drop (bump) at 10 s
function jolt(t: number): number {
  for (const at of [5, 15]) {
    if (t >= at && t < at + 0.1) return -0.6;
    if (t >= at + 0.1 && t < at + 0.2) return 0.8;
  }
  if (t >= 10 && t < 10.15) return 0.7;
  if (t >= 10.15 && t < 10.3) return -0.5;
  return 0;
}

function syntheticRun(overrides: Partial<RecordedRun> = {}): RecordedRun {
  const imu: ImuRow[] = [];
  for (let i = 0; i <= 20 * HZ; i++) {
    const t = i / HZ;
    imu.push([t, 0, 0, 1 + jolt(t), 0, 0, 0]);
  }
  const gps: RecordedRun['gps'] = [];
  for (let t = 0; t <= 20; t += 1) gps.push([t, 40 + t * 1e-4, -75, 5, t < 2.5 ? 0 : 36, 90]);
  return {
    id: 'r1',
    name: 'run001',
    vehicle: 'car',
    startedAt: '2026-12-01T10:00:00.000Z',
    durationS: 20,
    imu,
    gps,
    // a real pothole at 5 s (marked 1 s late), one at 15 s that is marked, a rock that never jolted
    marks: [{ t: 6, label: 'pothole' }, { t: 15.8, label: 'pothole' }, { t: 18, label: 'rock' }],
    ...overrides,
  };
}

describe('replay of a recorded run', () => {
  it('finds the jolts with the phone detector and scores them against the marks', () => {
    const run = syntheticRun();
    const result = replayRun(run);
    expect(result.detections.map((d) => d.shape)).toEqual(['pothole', 'bump', 'pothole']);
    expect(result.trace.length).toBeGreaterThan(100);
    const score = scoreReplay(result.detections, run.marks);
    expect(score).toMatchObject({ hits: 2, misses: 0, falseAlarms: 0, precision: 1, recall: 1 });
    expect(score.unmarked.map((d) => d.shape)).toEqual(['bump']);
    expect(score.confusion.rock).toEqual({ pothole: 0, bump: 0, spike: 0, missed: 1 });
  });

  it('counts a missed pothole and a pothole nobody marked', () => {
    const run = syntheticRun({ marks: [{ t: 6, label: 'pothole' }, { t: 12.5, label: 'pothole' }] });
    const score = scoreReplay(replayRun(run).detections, run.marks);
    expect(score).toMatchObject({ hits: 1, misses: 1, falseAlarms: 1, precision: 0.5, recall: 0.5 });
  });

  it('turns the speed gate off for runs without GPS', () => {
    const run = syntheticRun({ gps: [] });
    const result = replayRun(run);
    expect(result.speedGate).toBe(false);
    expect(result.detections.length).toBeGreaterThan(0);
  });

  it('exports the events and the summary numbers', () => {
    const run = syntheticRun();
    const result = replayRun(run);
    const score = scoreReplay(result.detections, run.marks);
    const csv = replayEventsCsv(run, score).trim().split('\n');
    expect(csv[0]).toBe('run,t,mark_label,detected_shape,p2p_g,speed_kmh,severity_score,result');
    expect(csv.filter((line) => line.endsWith(',hit'))).toHaveLength(2);
    expect(csv.filter((line) => line.endsWith(',MISSED'))).toHaveLength(1);
    expect(csv.filter((line) => line.endsWith(',unmarked'))).toHaveLength(1);
    expect(replaySummary(run, result, score)).toMatchObject({ run: 'run001', hits: 2, recall: 1, detections: 3 });
  });
});

describe('run files', () => {
  it('round trips through the CSV files', () => {
    const run = syntheticRun();
    const back = runFromCsv({ imu: imuCsv(run), gps: gpsCsv(run), marks: marksCsv(run) }, { id: 'x', name: 'run001' });
    expect(back.imu).toHaveLength(run.imu.length);
    expect(back.gps[3]).toEqual(run.gps[3]);
    expect(back.marks).toEqual(run.marks);
    expect(back.durationS).toBeCloseTo(20, 3);
  });

  it('writes a zip that opens again, also from picked files', async () => {
    const entries = await readZip(makeZip([{ name: 'a/b.txt', data: new TextEncoder().encode('hello') }]));
    expect(entries[0]!.name).toBe('a/b.txt');
    expect(new TextDecoder().decode(entries[0]!.data)).toBe('hello');

    const run = syntheticRun();
    const file = new File([runZip(run) as BlobPart], 'run001.zip');
    const opened = await runFromFiles([file], 'new-id', 'run009');
    expect(opened).toMatchObject({ id: 'new-id', name: 'run001', vehicle: 'car', startedAt: run.startedAt });
    expect(opened.marks).toEqual(run.marks);
  });

  it('says what is missing when the files are not a run', async () => {
    await expect(runFromFiles([new File(['x'], 'notes.txt')], 'id', 'run001')).rejects.toThrow('No imu.csv found');
  });

  it('names runs in order and keeps them on the phone', async () => {
    expect(nextRunName(['run001', 'run007'])).toBe('run008');
    expect(nextRunName([])).toBe('run001');
    await saveRun(syntheticRun({ id: 'kept' }));
    expect((await getRun('kept'))?.name).toBe('run001');
    expect((await listRuns()).map((r) => r.id)).toContain('kept');
  });
});
