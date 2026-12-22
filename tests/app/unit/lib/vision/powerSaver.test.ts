import { describe, expect, it } from 'vitest';
import { frameIntervalMs, NORMAL_FRAME_MS, SAVER_FRAME_MS } from '../../../../../app/src/lib/vision/powerSaver';

describe('frameIntervalMs', () => {
  it('runs at the normal rate while moving', () => {
    expect(frameIntervalMs({ speedKmh: 40, batteryLevel: 0.9, charging: false })).toBe(NORMAL_FRAME_MS);
    expect(frameIntervalMs({ speedKmh: null, batteryLevel: null, charging: null })).toBe(NORMAL_FRAME_MS);
  });

  it('slows down when stopped or low on battery', () => {
    expect(frameIntervalMs({ speedKmh: 0, batteryLevel: 0.9, charging: false })).toBe(SAVER_FRAME_MS);
    expect(frameIntervalMs({ speedKmh: 50, batteryLevel: 0.15, charging: false })).toBe(SAVER_FRAME_MS);
    expect(frameIntervalMs({ speedKmh: 50, batteryLevel: 0.15, charging: true })).toBe(NORMAL_FRAME_MS);
  });
});
