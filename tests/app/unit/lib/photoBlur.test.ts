import { describe, expect, it } from 'vitest';
import { blurVideoFrame, photoLayout, privateCells } from '../../../../app/src/lib/photoBlur';

describe('hazard photo layout (issue #6)', () => {
  it('scales a 1280x960 frame down to the 640 px limit', () => {
    const layout = photoLayout(1280, 960, { x: 0.4, y: 0.5, w: 0.2, h: 0.2 })!;
    expect(layout).toMatchObject({ width: 640, height: 480 });
  });

  it('keeps a small frame at its own size', () => {
    expect(photoLayout(320, 240, { x: 0.1, y: 0.1, w: 0.1, h: 0.1 })).toMatchObject({ width: 320, height: 240 });
  });

  it('keeps only the box and a small margin sharp', () => {
    const { sharp, width, height } = photoLayout(640, 480, { x: 0.5, y: 0.5, w: 0.2, h: 0.2 })!;
    // box is 128 x 96 px at (320, 240), with 10% padding on each side
    expect(sharp.x).toBe(307);
    expect(sharp.y).toBe(230);
    expect(sharp.w).toBeLessThanOrEqual(Math.ceil(128 * 1.2) + 1);
    expect(sharp.h).toBeLessThanOrEqual(Math.ceil(96 * 1.2) + 1);
    // most of the frame is blurred
    expect((sharp.w * sharp.h) / (width * height)).toBeLessThan(0.06);
  });

  it('clips a box at the frame edge', () => {
    const { sharp, width, height } = photoLayout(640, 480, { x: 0.9, y: 0.9, w: 0.3, h: 0.3 })!;
    expect(sharp.x + sharp.w).toBeLessThanOrEqual(width);
    expect(sharp.y + sharp.h).toBeLessThanOrEqual(height);
  });

  it('makes no photo for an empty frame, invalid box, or oversized sharp region', async () => {
    expect(photoLayout(0, 480, { x: 0.1, y: 0.1, w: 0.1, h: 0.1 })).toBeNull();
    expect(photoLayout(640, 480, { x: 0.1, y: 0.1, w: 0, h: 0.1 })).toBeNull();
    expect(photoLayout(640, 480, { x: Number.NaN, y: 0.1, w: 0.1, h: 0.1 })).toBeNull();
    expect(photoLayout(640, 480, { x: 0.1, y: 0.1, w: 0.8, h: 0.8 })).toBeNull();
    const video = { videoWidth: 640, videoHeight: 480 } as HTMLVideoElement;
    await expect(blurVideoFrame(video, { x: 0.1, y: 0.1, w: 0.8, h: 0.8 })).resolves.toBeNull();
  });
});

describe('faces and plates', () => {
  it('leaves at most five blocks across one, however large', () => {
    expect(privateCells(400, 600)).toEqual({ w: 3, h: 5 });
    expect(privateCells(2000, 1000)).toEqual({ w: 5, h: 3 });
    expect(privateCells(48, 48)).toEqual({ w: 2, h: 2 });
    expect(privateCells(8, 4)).toEqual({ w: 1, h: 1 });
  });
});
