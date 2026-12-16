import { describe, expect, it } from 'vitest';
import { analyzeFrame, lightingFromLuma } from './frameStats';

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
});
