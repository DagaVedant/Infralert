import type { Severity } from '../../data/types';

/**
 * Synthetic jolt signatures from spec 15.1, as vertical g over time. Used by
 * bench mode's test buttons and the crowd demo, so both feed the real detector
 * full waveforms rather than ready-made features.
 */
export type JoltKind = 'pothole' | 'bump' | 'rock';

export type Jolt = {
  /** extra vertical g at s seconds after the jolt starts */
  at: (s: number) => number;
  durationS: number;
  p2pG: number;
};

const POTHOLE_P2P_AT_30: Record<Severity, number> = { low: 0.6, medium: 1.1, high: 1.9 };

const between = (rand: () => number, lo: number, hi: number) => lo + rand() * (hi - lo);

/** Two flat lobes, the first half one way and the second half the other, splitting the peak-to-peak. */
function lobes(first: number, second: number, durationS: number) {
  return (s: number) => {
    if (s < 0 || s >= durationS) return 0;
    return s < durationS / 2 ? first : second;
  };
}

export function makeJolt(
  kind: JoltKind,
  rand: () => number,
  options: { severity?: Severity; speedKmh?: number } = {},
): Jolt {
  if (kind === 'pothole') {
    const speed = Math.max(options.speedKmh ?? 30, 1);
    const p2pG = POTHOLE_P2P_AT_30[options.severity ?? 'medium'] * Math.sqrt(speed / 30) * between(rand, 0.85, 1.15);
    const durationS = between(rand, 0.08, 0.2);
    // trough then peak
    return { at: lobes(-0.45 * p2pG, 0.55 * p2pG, durationS), durationS, p2pG };
  }
  if (kind === 'bump') {
    const p2pG = between(rand, 0.8, 1.4);
    const durationS = between(rand, 0.35, 0.6);
    // peak then trough
    return { at: lobes(0.55 * p2pG, -0.45 * p2pG, durationS), durationS, p2pG };
  }
  const p2pG = between(rand, 1.0, 2.5);
  const durationS = between(rand, 0.02, 0.06);
  return { at: (s) => (s >= 0 && s < durationS ? p2pG : 0), durationS, p2pG };
}
