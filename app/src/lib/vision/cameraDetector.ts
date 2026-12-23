import type { CameraDetection } from './modelPostprocess';

type WorkerResponse =
  | { type: 'ready' }
  | { type: 'detections'; sequence: number; detections: CameraDetection[] }
  | { type: 'error'; message: string }
  | { type: 'frameError'; message: string };

/** Detection stops only after this many frames in a row fail. */
export const MAX_FRAME_FAILURES = 5;

type CameraDetector = {
  ready: Promise<void>;
  sendFrame(bitmap: ImageBitmap): boolean;
  frameFailed(message: string): void;
  /** False while a frame is being looked at or the model is resting. */
  canTakeFrame(): boolean;
  dispose(): void;
};

export function createCameraDetector(
  onDetections: (detections: CameraDetection[], sequence: number) => void,
  onError: (message: string) => void,
): CameraDetector {
  const worker = new Worker(new URL('./detector.worker.ts', import.meta.url), { type: 'module' });
  let frameInFlight = false;
  let sentAt = 0;
  let restUntil = 0;
  // after a frame the model rests as long as it worked, so a slow phone is not pinned at 100%
  const answered = () => {
    frameInFlight = false;
    restUntil = performance.now() * 2 - sentAt;
  };
  let disposed = false;
  let sequence = 0;
  let failures = 0;
  const frameFailed = (message: string) => {
    failures += 1;
    if (failures === MAX_FRAME_FAILURES) onError(message);
  };
  let resolveReady: (() => void) | undefined;
  let rejectReady: ((error: Error) => void) | undefined;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const response = event.data;
    if (response.type === 'ready') {
      resolveReady?.();
    } else if (response.type === 'detections') {
      answered();
      failures = 0;
      onDetections(response.detections, response.sequence);
    } else if (response.type === 'frameError') {
      answered();
      frameFailed(response.message);
    } else {
      frameInFlight = false;
      const error = new Error(response.message);
      rejectReady?.(error);
      rejectReady = undefined;
      onError(response.message);
    }
  };
  worker.onerror = (event) => {
    frameInFlight = false;
    const message = event.message || 'Camera model worker failed';
    rejectReady?.(new Error(message));
    rejectReady = undefined;
    onError(message);
  };
  worker.postMessage({ type: 'initialize' });

  return {
    ready,
    frameFailed,
    canTakeFrame: () => !disposed && !frameInFlight && performance.now() >= restUntil,
    sendFrame(bitmap) {
      if (disposed || frameInFlight) {
        bitmap.close();
        return false;
      }
      frameInFlight = true;
      sentAt = performance.now();
      worker.postMessage({ type: 'frame', sequence: ++sequence, bitmap }, [bitmap]);
      return true;
    },
    dispose() {
      disposed = true;
      worker.terminate();
    },
  };
}
