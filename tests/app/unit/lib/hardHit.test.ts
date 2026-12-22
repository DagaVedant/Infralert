import { describe, expect, it } from 'vitest';
import { HardHitDetector, totalG } from '../../../../app/src/lib/hardHit';

const HZ = 60;

function feed(detector: HardHitDetector, trace: (t: number) => number, seconds: number, speed: number | null = 40) {
  const hits = [];
  for (let i = 0; i <= seconds * HZ; i += 1) {
    const t = i / HZ;
    const hit = detector.push(t, trace(t), speed);
    if (hit) hits.push(hit);
  }
  return hits;
}

// a drop at 1.0 s then a hard rebound at 1.1 s
const pothole = (t: number) => (t > 0.98 && t < 1.06 ? 0.2 : t >= 1.06 && t < 1.2 ? 3.4 : 1);

describe('hard hit detector', () => {
  it('reports a pothole-shaped hard hit once', () => {
    const hits = feed(new HardHitDetector({ thresholdG: 2.0 }), pothole, 3);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.peakOver1g).toBeCloseTo(2.4);
    expect(hits[0]!.troughOver1g).toBeCloseTo(-0.8);
    expect(hits[0]!.shape).toBe('pothole');
  });

  it('stays quiet below the vehicle threshold', () => {
    expect(feed(new HardHitDetector({ thresholdG: 2.6 }), pothole, 3)).toHaveLength(0);
  });

  it('ignores hits while stopped, such as picking up the phone', () => {
    expect(feed(new HardHitDetector({ thresholdG: 2.0 }), pothole, 3, 2)).toHaveLength(0);
  });

  it('calls a rise then a drop a bump', () => {
    const bump = (t: number) => (t > 0.98 && t < 1.12 ? 3.3 : t >= 1.12 && t < 1.25 ? 0.3 : 1);
    expect(feed(new HardHitDetector({ thresholdG: 2.0 }), bump, 3)[0]!.shape).toBe('bump');
  });

  it('computes total g from m/s^2', () => {
    expect(totalG(0, 0, 9.80665)).toBeCloseTo(1);
    expect(totalG(3, 4, 0)).toBeCloseTo(5 / 9.80665);
  });
});
