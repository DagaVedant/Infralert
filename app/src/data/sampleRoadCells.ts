import { createPrng } from '../lib/prng';
import { CELL_DEG, roadScore, type RoadCell } from '../lib/roadSegments';

// shortcut: too few phones have driven any road to score it, so the map colors them with made-up totals.
// Remove this file with SampleNote once real driver reports exist.

/** Made-up totals for every cell in view, so roads show colors. A cell with enough real phones wins. */
export function withSampleCells(
  real: RoadCell[],
  range: { minLatIdx: number; maxLatIdx: number; minLonIdx: number; maxLonIdx: number },
): RoadCell[] {
  const cells: RoadCell[] = [];
  for (let latIdx = range.minLatIdx; latIdx <= range.maxLatIdx; latIdx++) {
    for (let lonIdx = range.minLonIdx; lonIdx <= range.maxLonIdx; lonIdx++) {
      // mostly smooth, some worn, a few rough, the same every time for a cell
      const roll = createPrng(latIdx * Math.round(360 / CELL_DEG) + lonIdx)();
      const [hazards, hardHits] = roll < 0.65 ? [roll < 0.4 ? 0 : 1, 0] : roll < 0.87 ? [5, 0] : [6, 2];
      cells.push({ latIdx, lonIdx, distanceM: 1000, devices: 5, hazards, hardHits });
    }
  }
  return [...cells, ...real.filter((cell) => roadScore(cell) !== null)];
}
