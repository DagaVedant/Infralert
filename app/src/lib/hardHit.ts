import type { EventShape } from '../data/types';

/**
 * Finds hard hits in the phone's acceleration for incident reports (spec 30.3).
 * Works on the total acceleration in g, so it does not depend on how the
 * phone is mounted. A hit is measured as peak g over 1 g.
 */
export type HardHit = {
  /** seconds, same clock as the samples */
  t: number;
  /** highest total acceleration minus 1 g */
  peakOver1g: number;
  /** lowest total acceleration minus 1 g (negative for a drop) */
  troughOver1g: number;
  shape: EventShape;
};

export type HardHitOptions = {
  /** a sample at or above this (g over 1 g) starts a capture */
  thresholdG: number;
  /** seconds kept before and after the trigger */
  windowS?: number;
  /** seconds between two hits */
  minGapS?: number;
  /** shorter than this is a spike */
  spikeMaxS?: number;
  /** below this speed (km/h) hits are ignored; unknown speed is allowed */
  minSpeedKmh?: number;
};

type Sample = { t: number; dev: number };

export class HardHitDetector {
  private readonly thresholdG: number;
  private readonly windowS: number;
  private readonly minGapS: number;
  private readonly spikeMaxS: number;
  private readonly minSpeedKmh: number;
  private samples: Sample[] = [];
  private triggerT: number | null = null;
  private lastHitT = Number.NEGATIVE_INFINITY;

  constructor(options: HardHitOptions) {
    this.thresholdG = options.thresholdG;
    this.windowS = options.windowS ?? 0.5;
    this.minGapS = options.minGapS ?? 10;
    this.spikeMaxS = options.spikeMaxS ?? 0.08;
    this.minSpeedKmh = options.minSpeedKmh ?? 8;
  }

  /** Feed one sample. Returns a hit once its window is complete. */
  push(t: number, totalG: number, speedKmh: number | null): HardHit | null {
    if (!Number.isFinite(t) || !Number.isFinite(totalG)) return null;
    const dev = totalG - 1;
    this.samples.push({ t, dev });
    const keepFrom = t - this.windowS * 3;
    while (this.samples.length > 0 && this.samples[0]!.t < keepFrom) this.samples.shift();

    if (this.triggerT === null) {
      const slowEnough = speedKmh !== null && speedKmh < this.minSpeedKmh;
      if (!slowEnough && dev >= this.thresholdG && t - this.lastHitT >= this.minGapS) {
        this.triggerT = t;
      }
      return null;
    }

    if (t < this.triggerT + this.windowS) return null;
    const hit = this.finish(this.triggerT);
    this.lastHitT = this.triggerT;
    this.triggerT = null;
    return hit;
  }

  reset(): void {
    this.samples = [];
    this.triggerT = null;
    this.lastHitT = Number.NEGATIVE_INFINITY;
  }

  private finish(triggerT: number): HardHit {
    const window = this.samples.filter(
      (s) => s.t >= triggerT - this.windowS && s.t <= triggerT + this.windowS,
    );
    let peak = window[0]!;
    let trough = window[0]!;
    for (const sample of window) {
      if (sample.dev > peak.dev) peak = sample;
      if (sample.dev < trough.dev) trough = sample;
    }
    const half = this.thresholdG / 2;
    const above = window.filter((s) => Math.abs(s.dev) > half);
    const period = window.length > 1 ? (window[window.length - 1]!.t - window[0]!.t) / (window.length - 1) : 0;
    const duration = above.length > 0 ? above[above.length - 1]!.t - above[0]!.t + period : 0;
    const shape: EventShape =
      duration < this.spikeMaxS ? 'spike' : trough.t < peak.t ? 'pothole' : 'bump';
    return { t: triggerT, peakOver1g: peak.dev, troughOver1g: trough.dev, shape };
  }
}

/** Total acceleration in g from a DeviceMotionEvent reading in m/s^2. */
export function totalG(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z) / 9.80665;
}
