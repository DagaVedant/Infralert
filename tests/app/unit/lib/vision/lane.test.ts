import { describe, expect, it } from 'vitest';
import { estimateEventLane, estimateLane, type NormalizedBox } from '../../../../../app/src/lib/vision/lane';

const W = 60;
const H = 40;

/** Gray road filling the frame, with 2px wide white or yellow lines below the middle. */
function road(lines: Array<[number, 'white' | 'yellow']> = []) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i += 1) data.set([80, 80, 80, 255], i * 4);
  for (let y = Math.ceil(H * 0.5); y < H; y += 1) {
    for (const [x, color] of lines) {
      const rgb = color === 'white' ? [235, 235, 235] : [200, 160, 40];
      for (const dx of [0, 1]) {
        const o = (y * W + x + dx) * 4;
        data[o] = rgb[0];
        data[o + 1] = rgb[1];
        data[o + 2] = rgb[2];
      }
    }
  }
  return data;
}

function letterbox(
  source: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  frameWidth: number,
  frameHeight: number,
) {
  const scale = Math.min(frameWidth / sourceWidth, frameHeight / sourceHeight);
  const contentWidth = Math.round(sourceWidth * scale);
  const contentHeight = Math.round(sourceHeight * scale);
  const left = Math.floor((frameWidth - contentWidth) / 2);
  const top = Math.floor((frameHeight - contentHeight) / 2);
  const pixels = new Uint8ClampedArray(frameWidth * frameHeight * 4);
  for (let i = 0; i < frameWidth * frameHeight; i += 1) {
    pixels.set([114, 114, 114, 255], i * 4);
  }
  for (let y = 0; y < contentHeight; y += 1) {
    for (let x = 0; x < contentWidth; x += 1) {
      const sourceX = Math.min(sourceWidth - 1, Math.floor(x / scale));
      const sourceY = Math.min(sourceHeight - 1, Math.floor(y / scale));
      const sourceOffset = (sourceY * sourceWidth + sourceX) * 4;
      const frameOffset = ((top + y) * frameWidth + left + x) * 4;
      pixels.set(source.subarray(sourceOffset, sourceOffset + 4), frameOffset);
    }
  }
  return pixels;
}

/** A box 8px wide and 10px tall whose bottom center sits at (centerX, bottomY) pixels. */
function boxAt(centerX: number, bottomY: number): NormalizedBox {
  return {
    x: (centerX - 4) / W,
    y: (bottomY - 10) / H,
    width: 8 / W,
    height: 10 / H,
  };
}

const BOTH_LINES: Array<[number, 'white' | 'yellow']> = [
  [18, 'white'],
  [42, 'white'],
];

describe('lane estimation', () => {
  it('says ours when the box sits between the two lines', () => {
    expect(estimateLane(road(BOTH_LINES), W, H, boxAt(28, 36))).toBe('ours');
  });

  it('says left when the box sits left of the left line', () => {
    expect(estimateLane(road(BOTH_LINES), W, H, boxAt(8, 36))).toBe('left');
  });

  it('says right when the box sits right of the right line', () => {
    expect(estimateLane(road(BOTH_LINES), W, H, boxAt(52, 36))).toBe('right');
  });

  it('detects a yellow line as paint', () => {
    const lines: Array<[number, 'white' | 'yellow']> = [
      [18, 'white'],
      [42, 'yellow'],
    ];
    expect(estimateLane(road(lines), W, H, boxAt(28, 36))).toBe('ours');
  });

  it('returns unknown on a blank road', () => {
    expect(estimateLane(road(), W, H, boxAt(28, 36))).toBe('unknown');
  });

  it('returns unknown when only one line is found', () => {
    expect(estimateLane(road([[18, 'white']]), W, H, boxAt(28, 36))).toBe('unknown');
    expect(estimateLane(road([[42, 'white']]), W, H, boxAt(28, 36))).toBe('unknown');
  });

  it('returns unknown when the box is above the usable road area', () => {
    expect(estimateLane(road(BOTH_LINES), W, H, boxAt(28, 12))).toBe('unknown');
  });

  it('maps a source-frame detection through model letterboxing', () => {
    const frame = letterbox(road(BOTH_LINES), W, H, 60, 60);
    expect(estimateEventLane(frame, 60, 60, W, H, boxAt(28, 36))).toBe('middle');
    expect(estimateEventLane(frame, 60, 60, W, H, boxAt(8, 36))).toBe('left');
    expect(estimateEventLane(frame, 60, 60, W, H, boxAt(52, 36))).toBe('right');
  });

  it('keeps event lane unknown when letterboxed pixels have no lane lines', () => {
    const frame = letterbox(road(), W, H, 60, 60);
    expect(estimateEventLane(frame, 60, 60, W, H, boxAt(28, 36))).toBe('unknown');
  });
});
