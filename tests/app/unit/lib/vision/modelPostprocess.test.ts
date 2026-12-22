import { describe, expect, it } from 'vitest';
import { decodeYoloOutput, MODEL_SIZE } from '../../../../../app/src/lib/vision/modelPostprocess';

function outputWithCandidates(
  candidates: Array<{ cx: number; cy: number; w: number; h: number; pothole: number; crack: number }>,
): Float32Array {
  const count = 3549;
  // boxes below are written on a 640 grid
  const k = MODEL_SIZE / 640;
  const output = new Float32Array(6 * count);
  candidates.forEach((candidate, index) => {
    output[index] = candidate.cx * k;
    output[count + index] = candidate.cy * k;
    output[count * 2 + index] = candidate.w * k;
    output[count * 3 + index] = candidate.h * k;
    output[count * 4 + index] = candidate.pothole;
    output[count * 5 + index] = candidate.crack;
  });
  return output;
}

describe('YOLO output decoding', () => {
  it('unletterboxes detections into normalized source coordinates', () => {
    const predictions = outputWithCandidates([
      { cx: 320, cy: 320, w: 100, h: 100, pothole: 0.8, crack: 0.1 },
    ]);

    const [detection] = decodeYoloOutput(predictions, 640, 480);
    expect(detection).toMatchObject({
      category: 'pothole',
      box: { x: 0.421875, y: 0.3958333333333333, width: 0.15625, height: 0.20833333333333334 },
    });
    expect(detection?.confidence).toBeCloseTo(0.8);
  });

  it('filters by class-specific thresholds and suppresses overlapping boxes of the same class', () => {
    const predictions = outputWithCandidates([
      { cx: 320, cy: 320, w: 120, h: 100, pothole: 0.8, crack: 0.1 },
      { cx: 325, cy: 320, w: 120, h: 100, pothole: 0.7, crack: 0.1 },
      { cx: 320, cy: 320, w: 60, h: 80, pothole: 0.1, crack: 0.6 },
      { cx: 120, cy: 120, w: 40, h: 40, pothole: 0.28, crack: 0.1 },
    ]);

    const detections = decodeYoloOutput(
      predictions,
      640,
      640,
      { pothole: 0.4, crack: 0.65 },
    );

    expect(detections.map((detection) => detection.category)).toEqual(['pothole']);
    expect(detections[0].confidence).toBeCloseTo(0.8);
  });

  it('returns no detections for unsupported dimensions or invalid source sizes', () => {
    expect(decodeYoloOutput(new Float32Array(6), 640, 480)).toEqual([]);
    expect(decodeYoloOutput(new Float32Array(6 * 3549), 0, 480)).toEqual([]);
  });
});
