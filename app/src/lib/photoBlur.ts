import type { PhotoMeta } from '../../../packages/core/api.ts';
import { PARAMS } from '../../../packages/core/params.ts';
import type { Box } from './privacy/boxes';
import { findPrivateBoxes } from './privacy/client';

/**
 * Hazard photos (issue #6). A photo is made on the phone from the camera frame at
 * the moment of a detection. Everything outside the detection box is blurred
 * before the photo is stored. Faces and licence plates that the two phone models
 * find are blurred inside the box too (issue #64). The models miss some small
 * ones. Only the blurred JPEG leaves the phone.
 */

/** Normalized detection box, top left origin, 0..1 (TripEvent.detection_box). */
export type PhotoBox = { x: number; y: number; w: number; h: number };

export type PhotoLayout = {
  width: number;
  height: number;
  /** the part that stays sharp, in output pixels */
  sharp: { x: number; y: number; w: number; h: number };
};

/** Space kept sharp around the box, as a share of the box size. */
const SHARP_PADDING = 0.1;
/** Do not create a photo if the model's sharp region would cover most of the frame. */
const MAX_SHARP_AREA_RATIO = 0.5;
/** The blur draws the frame this many times smaller, then scales it back up. */
const BLUR_FACTOR = 24;
/** Added around each face or plate, as a share of its size. */
const PRIVATE_PADDING = 0.2;
/** Most blocks left across a face or plate, however large it is in the photo. */
const PRIVATE_CELLS = 5;
const JPEG_QUALITIES = [0.75, 0.6, 0.45, 0.3];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** How coarse to make one face or plate of this size in the photo. */
export function privateCells(width: number, height: number): { w: number; h: number } {
  const long = Math.max(width, height);
  const cells = Math.min(PRIVATE_CELLS, Math.max(1, Math.round(long / BLUR_FACTOR)));
  return {
    w: Math.max(1, Math.round((cells * width) / long)),
    h: Math.max(1, Math.round((cells * height) / long)),
  };
}

/** Output size (longest side at most maxPx) and sharp rectangle. Null for unsafe or empty input. */
export function photoLayout(
  sourceWidth: number,
  sourceHeight: number,
  box: PhotoBox,
  maxPx: number = PARAMS.photo.maxPx,
): PhotoLayout | null {
  if (
    ![sourceWidth, sourceHeight, box.x, box.y, box.w, box.h, maxPx].every(Number.isFinite) ||
    !(sourceWidth > 0 && sourceHeight > 0 && box.w > 0 && box.h > 0 && maxPx > 0)
  ) return null;
  const scale = Math.min(1, maxPx / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const left = clamp01(box.x - box.w * SHARP_PADDING);
  const top = clamp01(box.y - box.h * SHARP_PADDING);
  const right = clamp01(box.x + box.w * (1 + SHARP_PADDING));
  const bottom = clamp01(box.y + box.h * (1 + SHARP_PADDING));
  if (right <= left || bottom <= top) return null;
  const x = Math.floor(left * width);
  const y = Math.floor(top * height);
  const sharpWidth = Math.ceil(right * width) - x;
  const sharpHeight = Math.ceil(bottom * height) - y;
  if ((sharpWidth * sharpHeight) / (width * height) > MAX_SHARP_AREA_RATIO) return null;
  return {
    width,
    height,
    sharp: { x, y, w: sharpWidth, h: sharpHeight },
  };
}

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/**
 * The frame with everything outside the box blurred, as a JPEG within the server's
 * size limit. The blur scales the frame down and back up, which works in every
 * browser (canvas `filter` does not work in Safari). Null when it cannot be made.
 */
export async function blurOutsideBox(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  box: PhotoBox,
  /** faces and plates in source pixels */
  hide: Box[] = [],
): Promise<{ blob: Blob; meta: PhotoMeta } | null> {
  const layout = photoLayout(sourceWidth, sourceHeight, box);
  if (!layout || typeof document === 'undefined') return null;
  const { width, height, sharp } = layout;

  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(width / BLUR_FACTOR));
  small.height = Math.max(1, Math.round(height / BLUR_FACTOR));
  const smallContext = small.getContext('2d');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!smallContext || !context) return null;

  smallContext.imageSmoothingEnabled = true;
  smallContext.drawImage(source, 0, 0, small.width, small.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'low';
  context.drawImage(small, 0, 0, width, height);
  const scaleX = sourceWidth / width;
  const scaleY = sourceHeight / height;
  context.drawImage(
    source,
    sharp.x * scaleX, sharp.y * scaleY, sharp.w * scaleX, sharp.h * scaleY,
    sharp.x, sharp.y, sharp.w, sharp.h,
  );
  const tiny = document.createElement('canvas');
  const tinyContext = tiny.getContext('2d');
  if (!tinyContext) return null;
  for (const found of hide) {
    const x = (found.x - found.w * PRIVATE_PADDING) / scaleX;
    const y = (found.y - found.h * PRIVATE_PADDING) / scaleY;
    const w = (found.w * (1 + 2 * PRIVATE_PADDING)) / scaleX;
    const h = (found.h * (1 + 2 * PRIVATE_PADDING)) / scaleY;
    const toSmallX = small.width / width;
    const toSmallY = small.height / height;
    const cells = privateCells(w, h);
    tiny.width = cells.w;
    tiny.height = cells.h;
    tinyContext.drawImage(small, x * toSmallX, y * toSmallY, w * toSmallX, h * toSmallY, 0, 0, cells.w, cells.h);
    context.drawImage(tiny, 0, 0, cells.w, cells.h, x, y, w, h);
  }

  for (const quality of JPEG_QUALITIES) {
    const blob = await encode(canvas, quality);
    if (blob && blob.size > 0 && blob.size <= PARAMS.photo.maxBytes) {
      return { blob, meta: { mimeType: 'image/jpeg', bytes: blob.size, widthPx: width, heightPx: height } };
    }
  }
  return null;
}

/**
 * A blurred photo of the current video frame. Null when the camera has no frame
 * yet, or when faces and plates could not be checked.
 */
export async function blurVideoFrame(
  video: HTMLVideoElement | null,
  box: PhotoBox,
): Promise<{ blob: Blob; meta: PhotoMeta } | null> {
  if (!video || video.videoWidth === 0 || video.videoHeight === 0) return null;
  if (!photoLayout(video.videoWidth, video.videoHeight, box)) return null;
  try {
    // one frozen frame, so the boxes found belong to the pixels that are saved
    const frame = await createImageBitmap(video);
    const hide = await findPrivateBoxes(await createImageBitmap(frame));
    const photo = hide ? await blurOutsideBox(frame, frame.width, frame.height, box, hide) : null;
    frame.close();
    return photo;
  } catch {
    return null;
  }
}
