import { BENCH_PARAMS, ImuDetector, thresholdFor, type DetectorParams, type Shape } from '../../../../packages/core/detector.ts';
import type { MarkLabel, RecordedRun, RunMark } from './run';

/** Replays a recorded run through the phone's own detector (spec 17.2 and 17.3) and scores it against the marks. */
export type ReplayDetection = {
  t: number;
  shape: Shape;
  p2pG: number;
  speedKmh: number | null;
  severityScore: number;
};

export type ReplayResult = {
  detections: ReplayDetection[];
  /** vertical deviation in g, evenly thinned for the graph */
  trace: number[];
  traceHz: number;
  /** threshold line for the graph, at the run's typical speed */
  thresholdG: number;
  speedGate: boolean;
};

export type ReplayOptions = {
  baseThresholdG?: number;
  /** false for bench runs or runs without GPS (replay CLI --no-speed-gate) */
  speedGate?: boolean;
};

const TRACE_POINTS = 1200;

/** Speed at time t from the GPS rows, holding the last fix. Null before the first fix. */
export function speedAt(run: RecordedRun, t: number, from = { index: 0 }): number | null {
  const gps = run.gps;
  while (from.index + 1 < gps.length && gps[from.index + 1]![0] <= t) from.index += 1;
  const row = gps[from.index];
  return row && row[0] <= t ? row[4] : null;
}

export function replayRun(run: RecordedRun, options: ReplayOptions = {}): ReplayResult {
  const hasSpeed = run.gps.some((row) => row[4] !== null);
  const speedGate = (options.speedGate ?? true) && hasSpeed && run.vehicle !== 'bench';
  const params: Partial<DetectorParams> = {
    ...(run.vehicle === 'bench' ? BENCH_PARAMS : {}),
    ...(options.baseThresholdG === undefined ? {} : { baseThresholdG: options.baseThresholdG }),
    speedGate,
  };
  const detector = new ImuDetector(params, Date.parse(run.startedAt) || 0);
  const start = run.imu[0]?.[0] ?? 0;
  const cursor = { index: 0 };
  const dev: number[] = [];
  const speeds: number[] = [];
  const detections: ReplayDetection[] = [];
  const keep = (event: ReturnType<ImuDetector['push']>) => {
    if (event) {
      detections.push({ t: event.t, shape: event.shape, p2pG: event.p2pG, speedKmh: event.speedKmh, severityScore: event.severityScore });
    }
  };
  for (const [t, ax, ay, az, gx, gy, gz] of run.imu) {
    const speedKmh = speedAt(run, t, cursor);
    keep(detector.push({ t: t - start, a: [ax, ay, az], w: [gx, gy, gz], speedKmh }));
    dev.push(detector.lastDev ?? 0);
    if (speedKmh !== null) speeds.push(speedKmh);
  }
  keep(detector.flush());
  for (const d of detections) d.t += start;

  const step = Math.max(1, Math.ceil(dev.length / TRACE_POINTS));
  const trace: number[] = [];
  for (let i = 0; i < dev.length; i += step) {
    // keep the biggest swing in each slice so short jolts still show
    let pick = dev[i]!;
    for (let j = i + 1; j < Math.min(dev.length, i + step); j++) if (Math.abs(dev[j]!) > Math.abs(pick)) pick = dev[j]!;
    trace.push(pick);
  }
  const sorted = [...speeds].sort((a, b) => a - b);
  const typical = sorted.length ? sorted[Math.floor(sorted.length / 2)]! : null;
  const duration = Math.max(run.durationS, 1e-6);
  return {
    detections,
    trace,
    traceHz: trace.length / duration,
    thresholdG: thresholdFor(detector.params, typical),
    speedGate,
  };
}

/** How far before a mark a detection may be and still count for it (spec 17.2). */
export const MATCH_WINDOW_S = 3;

export type MarkResult = { mark: RunMark; detection: ReplayDetection | null };

export type ReplayScore = {
  marks: MarkResult[];
  /** detections that no mark claimed; not always wrong, check them on the graph */
  unmarked: ReplayDetection[];
  hits: number;
  misses: number;
  falseAlarms: number;
  precision: number | null;
  recall: number | null;
  /** per mark label: what the detector called it */
  confusion: Record<string, Record<Shape | 'missed', number>>;
};

export function scoreReplay(detections: ReplayDetection[], marks: RunMark[], windowS = MATCH_WINDOW_S): ReplayScore {
  const used = new Set<ReplayDetection>();
  const results: MarkResult[] = [...marks].sort((a, b) => a.t - b.t).map((mark) => {
    const candidates = detections.filter((d) => !used.has(d) && d.t <= mark.t + 0.25 && d.t >= mark.t - windowS);
    // the detection closest before the mark is the one the passenger felt
    const detection = candidates.sort((a, b) => Math.abs(mark.t - a.t) - Math.abs(mark.t - b.t))[0] ?? null;
    if (detection) used.add(detection);
    return { mark, detection };
  });
  const potholeMarks = results.filter((r) => r.mark.label === 'pothole');
  const hits = potholeMarks.filter((r) => r.detection?.shape === 'pothole').length;
  const misses = potholeMarks.length - hits;
  const potholeDetections = detections.filter((d) => d.shape === 'pothole');
  const falseAlarms = potholeDetections.filter(
    (d) => !results.some((r) => r.detection === d && r.mark.label === 'pothole'),
  ).length;
  const confusion: ReplayScore['confusion'] = {};
  for (const { mark, detection } of results) {
    const row = (confusion[mark.label] ??= { pothole: 0, bump: 0, spike: 0, missed: 0 });
    row[detection ? detection.shape : 'missed'] += 1;
  }
  return {
    marks: results,
    unmarked: detections.filter((d) => !used.has(d)),
    hits,
    misses,
    falseAlarms,
    precision: hits + falseAlarms > 0 ? hits / (hits + falseAlarms) : null,
    recall: hits + misses > 0 ? hits / (hits + misses) : null,
    confusion,
  };
}

const fixed = (value: number | null, digits: number) => (value === null ? '' : value.toFixed(digits));

/** replay_events.csv, one row per mark and per unmarked detection, as the replay CLI writes it. */
export function replayEventsCsv(run: RecordedRun, score: ReplayScore): string {
  const lines = ['run,t,mark_label,detected_shape,p2p_g,speed_kmh,severity_score,result'];
  const resultFor = (label: MarkLabel, detection: ReplayDetection | null) => {
    if (!detection) return 'MISSED';
    if (label === 'pothole') return detection.shape === 'pothole' ? 'hit' : 'wrong_shape';
    return 'detected';
  };
  for (const { mark, detection } of score.marks) {
    lines.push([
      run.name, mark.t.toFixed(3), mark.label, detection?.shape ?? '', fixed(detection?.p2pG ?? null, 3),
      fixed(detection?.speedKmh ?? null, 1), fixed(detection?.severityScore ?? null, 3), resultFor(mark.label, detection),
    ].join(','));
  }
  for (const d of score.unmarked) {
    lines.push([run.name, d.t.toFixed(3), '', d.shape, d.p2pG.toFixed(3), fixed(d.speedKmh, 1), d.severityScore.toFixed(3), 'unmarked'].join(','));
  }
  return lines.join('\n') + '\n';
}

/** Summary numbers for the write-up. */
export function replaySummary(run: RecordedRun, result: ReplayResult, score: ReplayScore) {
  return {
    run: run.name,
    vehicle: run.vehicle,
    durationS: Number(run.durationS.toFixed(1)),
    speedGate: result.speedGate,
    thresholdG: Number(result.thresholdG.toFixed(3)),
    detections: result.detections.length,
    potholeMarks: score.hits + score.misses,
    hits: score.hits,
    misses: score.misses,
    falseAlarms: score.falseAlarms,
    precision: score.precision === null ? null : Number(score.precision.toFixed(3)),
    recall: score.recall === null ? null : Number(score.recall.toFixed(3)),
    confusion: score.confusion,
  };
}
