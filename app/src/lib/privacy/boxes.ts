/** Decoding for the face and licence plate detectors (issue #64). Boxes are in source pixels. */
export type Box = { x: number; y: number; w: number; h: number };

export const PLATE_CONF = 0.25;
export const FACE_CONF = 0.5;

/**
 * Our YOLO face and plate model, output [1, 4 + 2, n] as cx, cy, w, h and two scores.
 * No suppression of overlaps, blurring the same place twice changes nothing.
 */
export function yoloBoxes(data: ArrayLike<number>, scale: number, left: number, top: number): Box[] {
  const n = data.length / 6;
  const boxes: Box[] = [];
  for (let i = 0; i < n; i++) {
    if (Math.max(data[4 * n + i], data[5 * n + i]) < PLATE_CONF) continue;
    const w = data[2 * n + i];
    const h = data[3 * n + i];
    boxes.push({
      x: (data[i] - w / 2 - left) / scale,
      y: (data[n + i] - h / 2 - top) / scale,
      w: w / scale,
      h: h / scale,
    });
  }
  return boxes;
}

/** One stride of YuNet, as OpenCV's FaceDetectorYN reads it. */
export function yunetBoxes(
  cls: ArrayLike<number>,
  obj: ArrayLike<number>,
  bbox: ArrayLike<number>,
  stride: number,
  inputWidth: number,
  scale: number,
): Box[] {
  const cols = inputWidth / stride;
  const boxes: Box[] = [];
  for (let i = 0; i < cls.length; i++) {
    if (Math.sqrt(cls[i] * obj[i]) < FACE_CONF) continue;
    const w = Math.exp(bbox[i * 4 + 2]) * stride;
    const h = Math.exp(bbox[i * 4 + 3]) * stride;
    const cx = ((i % cols) + bbox[i * 4]) * stride;
    const cy = (Math.floor(i / cols) + bbox[i * 4 + 1]) * stride;
    boxes.push({ x: (cx - w / 2) / scale, y: (cy - h / 2) / scale, w: w / scale, h: h / scale });
  }
  return boxes;
}
