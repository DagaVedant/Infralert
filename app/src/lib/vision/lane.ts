import type { CameraDetection } from './modelPostprocess';

// Checked on 116 US road photos with potholes from RDD2022 (Arya et al., 2022,
// CC BY-SA 4.0, still Street View frames rather than video). Not checked on a moving car.

/** Normalized detection box (x, y, width, height, top left origin, 0..1). */
export type NormalizedBox = CameraDetection['box'];

export type LaneSide = 'left' | 'ours' | 'right' | 'unknown';
export type EventLane = 'left' | 'middle' | 'right' | 'unknown';

/** The road is only usable below this share of the frame height. */
const ROAD_TOP_SHARE = 0.5;
/** How much brighter than the row mean a pixel must be to count as white paint. */
const BRIGHT_DELTA = 0.12;
/** Smallest share of usable rows a fitted line must cover to be trusted. */
const MIN_COVERAGE = 0.15;
/** Share of the bright runs that must lie on the fitted line. */
const INLIER_SHARE = 0.4;

function luma(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function isPaint(r: number, g: number, b: number, rowMean: number): boolean {
  if (r > 128 && g > 100 && r - b > 50) return true; // yellow paint
  return luma(r, g, b) > rowMean + BRIGHT_DELTA; // white paint on darker road
}

/** Least squares fit of x as a function of the row, the way a painted line leans. */
function fitVerticalLine(rows: number[], xs: number[]): ((row: number) => number) | null {
  const n = rows.length;
  if (n < 3) return null;
  const meanRow = rows.reduce((s, v) => s + v, 0) / n;
  const meanX = xs.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    const dy = rows[i] - meanRow;
    num += dy * (xs[i] - meanX);
    den += dy * dy;
  }
  const slope = den > 1e-6 ? num / den : 0; // perfectly straight line
  const intercept = meanX - slope * meanRow;
  return (row) => intercept + slope * row;
}

/**
 * A painted line only if enough rows actually lie on one straight line. Shadows, glare
 * and parked cars give bright runs scattered all over, which a plain fit would accept.
 */
function fitStraightLine(rows: number[], xs: number[], width: number, minRows: number): ((row: number) => number) | null {
  const tolerance = width * 0.03;
  let best: number[] = [];
  // every pair of rows a fixed distance apart proposes a line, the most supported one wins
  for (let i = 0; i + minRows - 1 < rows.length; i += 2) {
    for (let j = i + minRows - 1; j < rows.length; j += 3) {
      const slope = (xs[j] - xs[i]) / (rows[j] - rows[i]);
      const near = rows.flatMap((row, k) => (Math.abs(xs[i] + slope * (row - rows[i]) - xs[k]) <= tolerance ? [k] : []));
      if (near.length > best.length) best = near;
    }
  }
  if (best.length < minRows || best.length < rows.length * INLIER_SHARE) return null;
  return fitVerticalLine(best.map((k) => rows[k]), best.map((k) => xs[k]));
}

/**
 * Where a detection sits relative to the painted lane lines in the lower part
 * of the frame. The vehicle drives on the right side of the road. Returns
 * 'unknown' whenever a line cannot be found with confidence, so a caller never
 * gets a guess.
 */
export function estimateLane(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  box: NormalizedBox,
): LaneSide {
  const y0 = Math.ceil(height * ROAD_TOP_SHARE);
  const usableRows = height - y0;
  if (width <= 0 || height <= 0 || usableRows <= 0) return 'unknown';
  if (rgba.length < width * height * 4) return 'unknown';

  const boxBottomY = (box.y + box.height) * height;
  if (boxBottomY < y0) return 'unknown'; // box is above the usable road area
  const compareY = Math.min(height - 1, Math.max(y0, boxBottomY));

  const minRun = Math.max(1, Math.floor(width * 0.01));
  const leftRows: number[] = [];
  const leftXs: number[] = [];
  const rightRows: number[] = [];
  const rightXs: number[] = [];

  for (let row = y0; row < height; row += 1) {
    const rowBase = row * width * 4;
    let sum = 0;
    for (let x = 0; x < width; x += 1) {
      const o = rowBase + x * 4;
      sum += luma(rgba[o], rgba[o + 1], rgba[o + 2]);
    }
    const rowMean = sum / width;

    // runs of paint pixels in this row
    const runs: Array<[number, number]> = [];
    let start = -1;
    for (let x = 0; x < width; x += 1) {
      const o = rowBase + x * 4;
      const paint = isPaint(rgba[o], rgba[o + 1], rgba[o + 2], rowMean);
      if (paint && start < 0) start = x;
      if ((!paint || x === width - 1) && start >= 0) {
        const end = paint && x === width - 1 ? x + 1 : x;
        if (end - start >= minRun) runs.push([start, end]);
        start = -1;
      }
    }

    // the run nearest the middle of the frame on each side
    let left = -1;
    let right = -1;
    for (const [s, e] of runs) {
      const c = (s + e) / 2;
      if (c < width / 2 && (left < 0 || c > left)) left = c;
      if (c >= width / 2 && (right < 0 || c < right)) right = c;
    }
    if (left >= 0) {
      leftRows.push(row);
      leftXs.push(left);
    }
    if (right >= 0) {
      rightRows.push(row);
      rightXs.push(right);
    }
  }

  const minRows = Math.max(3, Math.ceil(usableRows * MIN_COVERAGE));
  if (leftRows.length < minRows || rightRows.length < minRows) return 'unknown';
  const leftAt = fitStraightLine(leftRows, leftXs, width, minRows);
  const rightAt = fitStraightLine(rightRows, rightXs, width, minRows);
  if (!leftAt || !rightAt) return 'unknown';

  const leftX = leftAt(compareY);
  const rightX = rightAt(compareY);
  if (leftX >= rightX) return 'unknown';

  const boxX = (box.x + box.width / 2) * width;
  const margin = Math.max(1, width * 0.01);
  if (boxX < leftX - margin) return 'left';
  if (boxX > rightX + margin) return 'right';
  if (boxX >= leftX + margin && boxX <= rightX - margin) return 'ours';
  return 'unknown';
}

/**
 * Estimate an event lane from the letterboxed pixels used by the model.
 * Detection boxes are in source-frame coordinates, so map them into the
 * letterboxed frame before comparing them with the visible road markings.
 */
export function estimateEventLane(
  rgba: ArrayLike<number>,
  frameWidth: number,
  frameHeight: number,
  sourceWidth: number,
  sourceHeight: number,
  box: NormalizedBox,
): EventLane {
  if (
    frameWidth <= 0 ||
    frameHeight <= 0 ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    return 'unknown';
  }
  const scale = Math.min(frameWidth / sourceWidth, frameHeight / sourceHeight);
  const contentWidth = Math.round(sourceWidth * scale);
  const contentHeight = Math.round(sourceHeight * scale);
  const left = Math.floor((frameWidth - contentWidth) / 2);
  const top = Math.floor((frameHeight - contentHeight) / 2);
  const mappedBox: NormalizedBox = {
    x: (left + box.x * contentWidth) / frameWidth,
    y: (top + box.y * contentHeight) / frameHeight,
    width: (box.width * contentWidth) / frameWidth,
    height: (box.height * contentHeight) / frameHeight,
  };
  const side = estimateLane(rgba, frameWidth, frameHeight, mappedBox);
  return side === 'ours' ? 'middle' : side;
}
