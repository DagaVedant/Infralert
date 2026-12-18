import { describe, expect, it } from 'vitest';
import { estimatePotholeSize } from './potholeSize';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('estimatePotholeSize', () => {
  it('estimates width from the box, mount height and field of view', () => {
    // bottom edge 0.4 of the frame below centre at 60 degrees FOV, phone 1.2 m up
    const size = estimatePotholeSize({ box: box(0.4, 0.8, 0.1, 0.1), mountHeightCm: 120, cameraFovDeg: 60 });
    expect(size.band).toBe('medium');
    expect(size.widthM).toBeCloseTo(0.4, 2);
  });

  it('uses the small and large cut offs', () => {
    const near = estimatePotholeSize({ box: box(0.4, 0.8, 0.05, 0.1), mountHeightCm: 120, cameraFovDeg: 60 });
    const wide = estimatePotholeSize({ box: box(0.2, 0.8, 0.6, 0.1), mountHeightCm: 120, cameraFovDeg: 60 });
    expect(near.band).toBe('small');
    expect(wide.band).toBe('large');
  });

  it('is unknown when the box is near the horizon', () => {
    expect(estimatePotholeSize({ box: box(0.4, 0.3, 0.1, 0.2), mountHeightCm: 120, cameraFovDeg: 60 })).toEqual({
      band: 'unknown',
      widthM: null,
    });
  });

  it('is unknown when the road is further than the distance limit', () => {
    const far = estimatePotholeSize({ box: box(0.4, 0.42, 0.1, 0.11), mountHeightCm: 250, cameraFovDeg: 60 });
    expect(far.band).toBe('unknown');
  });

  it('is unknown when an input is missing or invalid', () => {
    expect(estimatePotholeSize({ box: undefined, mountHeightCm: 120, cameraFovDeg: 60 }).band).toBe('unknown');
    expect(estimatePotholeSize({ box: box(0.4, 0.8, 0, 0.1), mountHeightCm: 120, cameraFovDeg: 60 }).band).toBe('unknown');
    expect(estimatePotholeSize({ box: box(0.4, 0.8, 0.1, 0.1), mountHeightCm: Number.NaN, cameraFovDeg: 60 }).band).toBe('unknown');
    expect(estimatePotholeSize({ box: box(0.4, 0.8, 0.1, 0.1), mountHeightCm: 120, cameraFovDeg: 0 }).band).toBe('unknown');
  });
});
