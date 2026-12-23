import { describe, expect, it } from 'vitest';
import { withSampleCells } from '../../../../app/src/data/sampleRoadCells';
import { roadScore } from '../../../../app/src/lib/roadSegments';

describe('sample road colors', () => {
  it('scores every cell the same way each time, and keeps a real scored cell', () => {
    const range = { minLatIdx: 4000, maxLatIdx: 4009, minLonIdx: -9000, maxLonIdx: -8991 };
    const cells = withSampleCells([], range);
    expect(cells).toEqual(withSampleCells([], range));
    const scores = cells.map((c) => roadScore(c)!);
    expect(scores.filter((s) => s >= 70).length).toBeGreaterThan(scores.length / 2);
    expect(scores.some((s) => s < 40)).toBe(true);
    const real = { ...cells[0]!, hazards: 9, devices: 8 };
    expect(withSampleCells([real], range).at(-1)).toBe(real);
  });
});
