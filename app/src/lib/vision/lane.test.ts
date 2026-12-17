import { describe, expect, it } from 'vitest';
import { estimateLane, type NormalizedBox } from './lane';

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
});