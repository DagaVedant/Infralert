/** Finds faces and licence plates in a photo before it is stored or sent (issue #64). */
import * as ort from 'onnxruntime-web/webgpu';
import faceUrl from '../../../../model/artifacts/face_detection_yunet_2023mar.onnx?url';
import plateUrl from '../../../../model/artifacts/infralert_blur_y11n_640_fp16.onnx?url';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import wasmMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import { yoloBoxes, yunetBoxes, type Box } from './boxes';

type Request = { id: number; bitmap: ImageBitmap };

const context = globalThis as unknown as {
  addEventListener(type: 'message', listener: (event: MessageEvent<Request>) => void): void;
  postMessage(message: { id: number; boxes: Box[] | null }): void;
};

const PLATE_SIZE = 640;
/** Long side of the face detector input. Small faces are lost below this. */
const FACE_SIZE = 1280;

let sessions: Promise<ort.InferenceSession[]> | null = null;

function load() {
  sessions ??= (async () => {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: wasmMjsUrl };
    const create = (url: string) =>
      ort.InferenceSession.create(url, { executionProviders: ['webgpu'] }).catch(() =>
        ort.InferenceSession.create(url, { executionProviders: ['wasm'] }),
      );
    return [await create(plateUrl), await create(faceUrl)];
  })().catch((error: unknown) => {
    sessions = null; // try again on the next photo
    throw error;
  });
  return sessions;
}

/** The bitmap drawn on a fill colour, as planar floats. */
function planes(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  [left, top, scale]: number[],
  fill: string,
  order: number[],
  divide: number,
): ort.Tensor {
  const canvas = new OffscreenCanvas(width, height);
  const draw = canvas.getContext('2d', { willReadFrequently: true })!;
  draw.fillStyle = fill;
  draw.fillRect(0, 0, width, height);
  draw.drawImage(bitmap, left, top, bitmap.width * scale, bitmap.height * scale);
  const pixels = draw.getImageData(0, 0, width, height).data;
  const size = width * height;
  const input = new Float32Array(3 * size);
  for (let i = 0; i < size; i++) {
    for (let c = 0; c < 3; c++) input[c * size + i] = pixels[i * 4 + order[c]] / divide;
  }
  return new ort.Tensor('float32', input, [1, 3, height, width]);
}

async function detect(bitmap: ImageBitmap): Promise<Box[]> {
  const [plate, face] = await load();

  const scale = Math.min(PLATE_SIZE / bitmap.width, PLATE_SIZE / bitmap.height);
  const left = Math.floor((PLATE_SIZE - Math.round(bitmap.width * scale)) / 2);
  const top = Math.floor((PLATE_SIZE - Math.round(bitmap.height * scale)) / 2);
  const plateInput = planes(bitmap, PLATE_SIZE, PLATE_SIZE, [left, top, scale], 'rgb(114,114,114)', [0, 1, 2], 255);
  const plateOutput = (await plate.run({ [plate.inputNames[0]]: plateInput }))[plate.outputNames[0]];
  const boxes = yoloBoxes(plateOutput.data as Float32Array, scale, left, top);

  // YuNet takes BGR bytes and sides that are multiples of 32, padded right and below
  const faceScale = Math.min(FACE_SIZE / Math.max(bitmap.width, bitmap.height), 2);
  const width = Math.ceil((bitmap.width * faceScale) / 32) * 32;
  const height = Math.ceil((bitmap.height * faceScale) / 32) * 32;
  const faceInput = planes(bitmap, width, height, [0, 0, faceScale], '#000', [2, 1, 0], 1);
  const out = await face.run({ [face.inputNames[0]]: faceInput });
  for (const stride of [8, 16, 32]) {
    boxes.push(
      ...yunetBoxes(
        out[`cls_${stride}`].data as Float32Array,
        out[`obj_${stride}`].data as Float32Array,
        out[`bbox_${stride}`].data as Float32Array,
        stride,
        width,
        faceScale,
      ),
    );
  }
  return boxes;
}

context.addEventListener('message', ({ data: { id, bitmap } }) => {
  detect(bitmap)
    .catch(() => null)
    .then((boxes) => context.postMessage({ id, boxes }))
    .finally(() => bitmap.close());
});
