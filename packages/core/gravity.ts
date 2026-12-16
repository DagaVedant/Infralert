/**
 * Gravity estimate for the phone IMU (spec 7.3, port of the Bus boot
 * calibration and gravityTauS low-pass). Vectors are in g.
 */
export type Vec3 = [number, number, number];

export type GravityParams = {
  /** low-pass time constant while driving */
  tauS: number;
  /** seconds averaged for a calibration */
  calibrateS: number;
  /** the first calibration needs the vehicle below this speed */
  calibrateMaxKmh: number;
  /** recalibrate after standing below this speed... */
  stopMaxKmh: number;
  /** ...for this long */
  stopS: number;
  /** a gravity direction change above this within mountShiftWindowS is a mount shift */
  mountShiftDeg: number;
  mountShiftWindowS: number;
  /** triggers are ignored this long after a mount shift */
  mountShiftQuietS: number;
};

export const GRAVITY_PARAMS: GravityParams = {
  tauS: 2.0,
  calibrateS: 2.0,
  calibrateMaxKmh: 3,
  stopMaxKmh: 1,
  stopS: 10,
  mountShiftDeg: 10,
  mountShiftWindowS: 1,
  mountShiftQuietS: 2,
};

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: Vec3): number => Math.sqrt(dot(a, a));

function angleDeg(a: Vec3, b: Vec3): number {
  const n = norm(a) * norm(b);
  if (n === 0) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / n))) * 180) / Math.PI;
}

function mean(samples: { a: Vec3 }[]): Vec3 {
  const sum: Vec3 = [0, 0, 0];
  for (const { a } of samples) {
    sum[0] += a[0];
    sum[1] += a[1];
    sum[2] += a[2];
  }
  const n = Math.max(1, samples.length);
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}

export type GravityUpdate = {
  /** gravity vector, or null until the first calibration finishes */
  gravity: Vec3 | null;
  /** true for the sample where a mount shift was found */
  mountShift: boolean;
  /** true while triggers must be ignored (calibrating or after a mount shift) */
  quiet: boolean;
};

export class GravityEstimator {
  private readonly p: GravityParams;
  private g: Vec3 | null = null;
  private recent: { t: number; a: Vec3 }[] = [];
  private history: { t: number; g: Vec3 }[] = [];
  private stoppedSince: number | null = null;
  private lastT: number | null = null;
  private quietUntil = Number.NEGATIVE_INFINITY;
  private needsRecalibration = false;
  mountShifts = 0;

  constructor(params: Partial<GravityParams> = {}) {
    this.p = { ...GRAVITY_PARAMS, ...params };
  }

  get gravity(): Vec3 | null {
    return this.g;
  }

  /** Force a gravity vector, as Bus setGravity() did. */
  setGravity(g: Vec3): void {
    this.g = [...g];
    this.history = [];
    this.needsRecalibration = false;
  }

  update(t: number, a: Vec3, speedKmh: number | null): GravityUpdate {
    const dt = this.lastT === null ? 0 : Math.max(0, t - this.lastT);
    this.lastT = t;
    this.recent.push({ t, a });
    while (this.recent.length > 0 && this.recent[0]!.t < t - this.p.calibrateS) this.recent.shift();
    const window = this.recent.length > 1 ? this.recent[this.recent.length - 1]!.t - this.recent[0]!.t : 0;
    const fullWindow = window >= this.p.calibrateS - 0.05;

    // 1. initial calibration while stopped
    if (this.g === null) {
      const slow = speedKmh === null || speedKmh < this.p.calibrateMaxKmh;
      if (!slow) this.recent = [];
      if (slow && fullWindow) this.setGravity(mean(this.recent));
      return { gravity: this.g, mountShift: false, quiet: true };
    }

    // 3. recalibration at stops longer than stopS
    const stopped = speedKmh !== null && speedKmh < this.p.stopMaxKmh;
    if (!stopped) this.stoppedSince = null;
    else if (this.stoppedSince === null) this.stoppedSince = t;
    if (this.stoppedSince !== null && t - this.stoppedSince >= this.p.stopS && fullWindow) {
      this.setGravity(mean(this.recent));
      this.stoppedSince = t;
    } else {
      // 2. low-pass tracking
      const alpha = dt / (this.p.tauS + dt);
      this.g = [
        this.g[0] + alpha * (a[0] - this.g[0]),
        this.g[1] + alpha * (a[1] - this.g[1]),
        this.g[2] + alpha * (a[2] - this.g[2]),
      ];
    }

    // 4. mount shift: the direction moved too far within the window
    this.history.push({ t, g: [...this.g] });
    while (this.history.length > 0 && this.history[0]!.t < t - this.p.mountShiftWindowS) this.history.shift();
    let mountShift = false;
    if (t >= this.quietUntil && this.history.length > 1 && angleDeg(this.history[0]!.g, this.g) > this.p.mountShiftDeg) {
      mountShift = true;
      this.mountShifts += 1;
      this.quietUntil = t + this.p.mountShiftQuietS;
      this.needsRecalibration = true;
      this.history = [];
    }
    return { gravity: this.g, mountShift, quiet: t < this.quietUntil };
  }

  /** True after a mount shift until the next stop recalibrates. */
  get awaitingRecalibration(): boolean {
    return this.needsRecalibration;
  }
}
