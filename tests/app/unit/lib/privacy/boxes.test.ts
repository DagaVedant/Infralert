import { describe, expect, it } from 'vitest';
import { yoloBoxes, yunetBoxes } from '../../../../../app/src/lib/privacy/boxes';

describe('face and plate decoding (issue #64)', () => {
  it('maps a letterboxed YOLO box back to the frame and drops weak ones', () => {
    // two candidates, columns are cx, cy, w, h, face, plate
    const data = [320, 100, 320, 100, 64, 10, 32, 10, 0.9, 0.1, 0.0, 0.2];
    expect(yoloBoxes(data, 0.5, 0, 140)).toEqual([{ x: 576, y: 328, w: 128, h: 64 }]);
  });

  it('places a YuNet face on its grid cell', () => {
    // a 4 by 2 grid at stride 8, the face in column 1 of row 1
    const cls = [0, 0, 0, 0, 0, 1, 0, 0];
    const bbox = new Array(32).fill(0);
    bbox.splice(20, 4, 0.5, 0.5, Math.log(2), Math.log(2));
    expect(yunetBoxes(cls, cls, bbox, 8, 32, 2)).toEqual([{ x: 2, y: 2, w: 8, h: 8 }]);
  });
});
