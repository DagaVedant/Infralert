import * as ort from 'onnxruntime-web/webgpu';
import modelUrl from '../../../../model/artifacts/infralert_y11s_fp16.onnx?url';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import wasmMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import { estimateEventLane } from './lane';
import { decodeYoloOutput, MODEL_SIZE } from './modelPostprocess';

type WorkerRequest =
  | { type: 'initialize' }
  | { type: 'frame'; sequence: number; bitmap: ImageBitmap };

type WorkerResponse =
  | { type: 'ready' }
  | { type: 'detections'; sequence: number; detections: ReturnType<typeof decodeYoloOutput> }
  | { type: 'error'; message: string }
  | { type: 'frameError'; message: string };

type WorkerContext = {
  addEventListener(type: 'message', listener: (event: MessageEvent<WorkerRequest>) => void): void;
  postMessage(message: WorkerResponse): void;
};

const workerContext = globalThis as unknown as WorkerContext;
let session: ort.InferenceSession | null = null;
let initializing: Promise<void> | null = null;

async function initialize(): Promise<void> {
  if (session) return;
  initializing ??= (async () => {
    ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: wasmMjsUrl };
    const create = (provider: 'webgpu' | 'wasm') =>
      ort.InferenceSession.create(modelUrl, {
        executionProviders: [provider],
        graphOptimizationLevel: 'all',
        // the CPU path otherwise keeps its peak working memory for good
        enableCpuMemArena: false,
      });
    // the GPU is about ten times faster, the CPU path covers phones that cannot run it
    session = await create('webgpu').catch(() => create('wasm'));
  })();
  await initializing;
}

// made once: a new canvas and buffer for every frame piles up faster than a phone frees them
let canvas: OffscreenCanvas | null = null;
let input: Float32Array | null = null;

function makeInput(bitmap: ImageBitmap): { input: Float32Array; pixels: Uint8ClampedArray } {
  const scale = Math.min(MODEL_SIZE / bitmap.width, MODEL_SIZE / bitmap.height);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const left = Math.floor((MODEL_SIZE - width) / 2);
  const top = Math.floor((MODEL_SIZE - height) / 2);
  canvas ??= new OffscreenCanvas(MODEL_SIZE, MODEL_SIZE);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Camera preprocessing is unavailable');
  context.fillStyle = 'rgb(114, 114, 114)';
  context.fillRect(0, 0, MODEL_SIZE, MODEL_SIZE);
  context.drawImage(bitmap, left, top, width, height);

  const pixels = context.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE).data;
  const planeSize = MODEL_SIZE * MODEL_SIZE;
  input ??= new Float32Array(3 * planeSize);
  for (let pixel = 0; pixel < planeSize; pixel++) {
    input[pixel] = pixels[pixel * 4] / 255;
    input[planeSize + pixel] = pixels[pixel * 4 + 1] / 255;
    input[planeSize * 2 + pixel] = pixels[pixel * 4 + 2] / 255;
  }
  return { input, pixels };
}

async function infer(sequence: number, bitmap: ImageBitmap): Promise<void> {
  try {
    await initialize();
    if (!session) throw new Error('Camera model did not initialize');
    const frame = makeInput(bitmap);
    const input = new ort.Tensor('float32', frame.input, [1, 3, MODEL_SIZE, MODEL_SIZE]);
    const result = await session.run({ [session.inputNames[0]]: input });
    const output = result[session.outputNames[0]];
    if (!(output?.data instanceof Float32Array)) {
      throw new Error('Camera model returned an unsupported output');
    }
    const detections = decodeYoloOutput(output.data, bitmap.width, bitmap.height).map((detection) => ({
      ...detection,
      lane: estimateEventLane(
        frame.pixels,
        MODEL_SIZE,
        MODEL_SIZE,
        bitmap.width,
        bitmap.height,
        detection.box,
      ),
    }));
    workerContext.postMessage({
      type: 'detections',
      sequence,
      detections,
    });
  } catch (error) {
    workerContext.postMessage({
      type: session ? 'frameError' : 'error',
      message: error instanceof Error ? error.message : 'Camera inference failed',
    });
  } finally {
    bitmap.close();
  }
}

workerContext.addEventListener('message', (event) => {
  if (event.data.type === 'initialize') {
    void initialize()
      .then(() => workerContext.postMessage({ type: 'ready' }))
      .catch((error: unknown) =>
        workerContext.postMessage({
          type: 'error',
          message: error instanceof Error ? error.message : 'Camera model could not start',
        }),
      );
  } else {
    void infer(event.data.sequence, event.data.bitmap);
  }
});
