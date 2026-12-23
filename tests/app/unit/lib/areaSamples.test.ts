import { beforeEach, describe, expect, it } from 'vitest';
import { areaSample, withAreaSamples } from '../../../../app/src/data/areaSamples';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
  });
});

describe('sample areas', () => {
  it('adds hazards around a phone with none near, and finds them again by id', () => {
    const here = { lat: 43.0, lon: -89.4 };
    const all = withAreaSamples([], here);
    const near = all.filter((h) => h.id.endsWith('@near'));
    expect(near).toHaveLength(40);
    expect(Math.abs(near[0]!.lat - here.lat)).toBeLessThan(0.02);
    expect(areaSample(near[0]!.id)).toEqual(near[0]);
    expect(areaSample(all.at(-1)!.id)).toEqual(all.at(-1));
    expect(areaSample('s1')).toBeUndefined();
  });

  it('puts samples on roads in Monroe and Robbinsville without a second set around a phone there', () => {
    const all = withAreaSamples([], { lat: 40.3305, lon: -74.429 });
    const nj = all.filter((h) => h.id.endsWith('@nj'));
    expect(nj).toHaveLength(40);
    expect(all.some((h) => h.id.endsWith('@near'))).toBe(false);
    expect(areaSample(nj[25]!.id)).toEqual(nj[25]);
  });

  it('adds none around a phone with enough hazards near, and one is not enough', () => {
    const real = withAreaSamples([], null).at(-1)!;
    const near = (count: number) => withAreaSamples(Array(count).fill(real), real).some((h) => h.id.endsWith('@near'));
    expect([near(1), near(5)]).toEqual([true, false]);
  });
});
