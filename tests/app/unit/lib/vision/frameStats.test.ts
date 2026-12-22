import { describe, expect, it } from 'vitest';
import { analyzeFrame, lightingFromLuma, mountProblem } from '../../../../../app/src/lib/vision/frameStats';

function frame(r: number, g: number, b: number, n = 4) {
  const data = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i += 1) data.set([r, g, b, 255], i * 4);
  return data;
}

describe('frame stats', () => {
  it('measures brightness', () => {
    expect(analyzeFrame(frame(255, 255, 255), 2, 2).luma).toBeCloseTo(1, 2);
    expect(analyzeFrame(frame(0, 0, 0), 2, 2).luma).toBe(0);
  });

  it('does not warn on an empty frame', () => {
    expect(lightingFromLuma(analyzeFrame(new Uint8ClampedArray(0), 0, 0).luma)).toBe('good');
  });

  it('grades lighting', () => {
    expect(lightingFromLuma(0.05)).toBe('dark');
    expect(lightingFromLuma(0.2)).toBe('dim');
    expect(lightingFromLuma(0.5)).toBe('good');
  });

  it('flags a view that is mostly sky or dashboard', () => {
    const sky = analyzeFrame(frame(200, 220, 255, 16), 4, 4);
    expect(mountProblem(sky)).toBe('sky');
    const rows = new Uint8ClampedArray(16 * 4);
    for (let i = 0; i < 16; i += 1) {
      const v = i < 8 ? 120 : 0;
      rows.set([v, v, v, 255], i * 4);
    }
    expect(mountProblem(analyzeFrame(rows, 4, 4))).toBe(null);
    const dash = new Uint8ClampedArray(16 * 4);
    for (let i = 0; i < 16; i += 1) {
      const v = i < 8 ? 250 : 0;
      dash.set([v, v - 40, v - 40, 255], i * 4);
    }
    expect(mountProblem(analyzeFrame(dash, 4, 4))).toBe('dashboard');
  });
});
