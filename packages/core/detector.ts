/**
 * Streaming IMU pothole detector (spec 8), ported from the Bus detector.
 * Every window and duration is in seconds, never samples, because phones give
 * about 60 Hz where Bus ran at 200 Hz. Starting values come from Bus and are
 * to be retuned on phone recordings.
 */
import { dot, GravityEstimator, type Vec3 } from "./gravity.ts";

export type DetectorParams = {
  gravityTauS: number;
  minSpeedKmh: number;
  speedGate: boolean;
  baseThresholdG: number;
  thresholdPerKmh: number;
  preS: number;
  postS: number;
  featurePreS: number;
  featurePostS: number;
  spikeMaxS: number;
  minGapM: number;
  minGapS: number;
  severityRefKmh: number;
  severityMedium: number;
  severityHigh: number;
};

export const DETECTOR_PARAMS: DetectorParams = {
  gravityTauS: 2.0,
  minSpeedKmh: 8,
  speedGate: true,
  baseThresholdG: 0.35,
  thresholdPerKmh: 0.005,
  preS: 1.0,
  postS: 1.0,
  featurePreS: 0.5,
  featurePostS: 0.5,
  spikeMaxS: 0.08,
  minGapM: 10,
  minGapS: 0.5,
  severityRefKmh: 30,
  severityMedium: 0.8,
  severityHigh: 1.5,
};

/** Bench mode (spec 17.4): lower threshold and no speed gate. */
export const BENCH_PARAMS: Partial<DetectorParams> = { speedGate: false, baseThresholdG: 0.2, thresholdPerKmh: 0 };

export type MotionSample = {
  /** monotonic seconds since trip start */
  t: number;
  /** accelerationIncludingGravity in g */
  a: Vec3;
  /** rotationRate in deg/s */
  w: Vec3;
  speedKmh: number | null;
  lat?: number;
  lon?: number;
  accuracyM?: number;
  heading?: number | null;
};

export type Shape = "pothole" | "bump" | "spike";
export type Severity = "low" | "medium" | "high";

export type ImuEvent = {
  t: number;
  wallTime: string;
  lat: number;
  lon: number;
  accuracyM: number;
  heading: number | null;
  speedKmh: number | null;
  peakG: number;
  troughG: number;
  p2pG: number;
  durationS: number;
  gyroPeakDps: number;
  shape: Shape;
  severity: Severity;
  severityScore: number;
  window: { dev: Float32Array; speedKmh: Float32Array; sampleHz: number };
};

type Point = { t: number; dev: number; wPerp: number; speed: number | null; sample: MotionSample };

export function thresholdFor(params: DetectorParams, speedKmh: number | null): number {
  return params.baseThresholdG + params.thresholdPerKmh * (speedKmh ?? 0);
}

export function severityFor(params: DetectorParams, score: number): Severity {
  if (score >= params.severityHigh) return "high";
  if (score >= params.severityMedium) return "medium";
  return "low";
}

export class ImuDetector {
  readonly params: DetectorParams;
  readonly gravity: GravityEstimator;
  private readonly tripStartMs: number;
  private history: Point[] = [];
  private capture: { trigger: Point; points: Point[] } | null = null;
  private lastEventT = Number.NEGATIVE_INFINITY;
  private lastEventDistance = Number.NEGATIVE_INFINITY;
  private lastT: number | null = null;
  private times: number[] = [];
  distanceM = 0;
  /** Vertical deviation of the last sample in g, for graphs. Null while gravity calibrates. */
  lastDev: number | null = null;

  constructor(params: Partial<DetectorParams> = {}, tripStartMs = Date.now(), gravity?: GravityEstimator) {
    this.params = { ...DETECTOR_PARAMS, ...params };
    this.tripStartMs = tripStartMs;
    this.gravity = gravity ?? new GravityEstimator({ tauS: this.params.gravityTauS });
  }

  /** Measured sample rate over the last second or so. */
  get sampleHz(): number {
    if (this.times.length < 2) return 60;
    const span = this.times[this.times.length - 1]! - this.times[0]!;
    return span > 0 ? (this.times.length - 1) / span : 60;
  }

  push(sample: MotionSample): ImuEvent | null {
    const dt = this.lastT === null ? 0 : Math.max(0, sample.t - this.lastT);
    this.lastT = sample.t;
    this.times.push(sample.t);
    while (this.times.length > 2 && this.times[0]! < sample.t - 1) this.times.shift();

    // 1. gravity
    const update = this.gravity.update(sample.t, sample.a, sample.speedKmh);
    if (update.mountShift) this.capture = null;
    const g = update.gravity;
    if (!g) return null;
    const gNorm = Math.sqrt(dot(g, g));
    if (gNorm === 0) return null;
    const gHat: Vec3 = [g[0] / gNorm, g[1] / gNorm, g[2] / gNorm];

    // 2. vertical deviation, 3. gyro perpendicular to vertical
    const dev = dot(sample.a, gHat) - gNorm;
    this.lastDev = dev;
    const wv = dot(sample.w, gHat);
    const wPerpVec: Vec3 = [sample.w[0] - wv * gHat[0], sample.w[1] - wv * gHat[1], sample.w[2] - wv * gHat[2]];
    const wPerp = Math.sqrt(dot(wPerpVec, wPerpVec));

    // 4. distance
    if (sample.speedKmh !== null) this.distanceM += (sample.speedKmh / 3.6) * dt;

    const point: Point = { t: sample.t, dev, wPerp, speed: sample.speedKmh, sample };

    // 7. keep capturing until postS after the trigger
    if (this.capture) {
      this.capture.points.push(point);
      if (sample.t >= this.capture.trigger.t + this.params.postS) {
        const event = this.finish(this.capture.trigger, this.capture.points);
        this.capture = null;
        this.pushHistory(point);
        return event;
      }
      return null;
    }

    // 5. history ring
    this.pushHistory(point);

    // 6. trigger
    if (update.quiet) return null;
    const p = this.params;
    if (p.speedGate && (sample.speedKmh === null || sample.speedKmh < p.minSpeedKmh)) return null;
    if (sample.t - this.lastEventT < p.minGapS) return null;
    if (sample.speedKmh !== null && this.distanceM - this.lastEventDistance < p.minGapM) return null;
    if (Math.abs(dev) <= thresholdFor(p, sample.speedKmh)) return null;

    this.lastEventT = sample.t;
    this.lastEventDistance = this.distanceM;
    this.capture = { trigger: point, points: [...this.history] };
    return null;
  }

  /** Ends the trip. An event still being captured is finished with what it has. */
  flush(): ImuEvent | null {
    if (!this.capture) return null;
    const event = this.finish(this.capture.trigger, this.capture.points);
    this.capture = null;
    return event;
  }

  private pushHistory(point: Point): void {
    this.history.push(point);
    while (this.history.length > 0 && this.history[0]!.t < point.t - this.params.preS) this.history.shift();
  }

  private finish(trigger: Point, points: Point[]): ImuEvent {
    const p = this.params;
    const feature = points.filter((x) => x.t >= trigger.t - p.featurePreS && x.t <= trigger.t + p.featurePostS);
    let peak = feature[0]!;
    let trough = feature[0]!;
    let gyroPeak = 0;
    for (const x of feature) {
      if (x.dev > peak.dev) peak = x;
      if (x.dev < trough.dev) trough = x;
      gyroPeak = Math.max(gyroPeak, x.wPerp);
    }
    const half = thresholdFor(p, trigger.speed) / 2;
    const above = feature.filter((x) => Math.abs(x.dev) > half);
    const period = 1 / this.sampleHz;
    const durationS = above.length > 0 ? above[above.length - 1]!.t - above[0]!.t + period : period;
    const shape: Shape = durationS < p.spikeMaxS ? "spike" : trough.t < peak.t ? "pothole" : "bump";
    const p2pG = peak.dev - trough.dev;
    const severityScore = p2pG * Math.sqrt(p.severityRefKmh / Math.max(trigger.speed ?? 0, 10));
    const s = trigger.sample;
    return {
      t: trigger.t,
      wallTime: new Date(this.tripStartMs + trigger.t * 1000).toISOString(),
      lat: s.lat ?? 0,
      lon: s.lon ?? 0,
      accuracyM: s.accuracyM ?? Number.POSITIVE_INFINITY,
      heading: s.heading ?? null,
      speedKmh: trigger.speed,
      peakG: peak.dev,
      troughG: trough.dev,
      p2pG,
      durationS,
      gyroPeakDps: gyroPeak,
      shape,
      severity: severityFor(p, severityScore),
      severityScore,
      window: {
        dev: Float32Array.from(points.map((x) => x.dev)),
        speedKmh: Float32Array.from(points.map((x) => x.speed ?? 0)),
        sampleHz: this.sampleHz,
      },
    };
  }
}
