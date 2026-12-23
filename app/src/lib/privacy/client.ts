import type { Box } from './boxes';

/** A phone that cannot finish in this time sends no photo. */
const TIMEOUT_MS = 30_000;

/** The blur models are unloaded after this long with no photo to check. */
const IDLE_MS = 20_000;

let worker: Worker | null = null;
let nextId = 0;
let pending = 0;
let idle: ReturnType<typeof setTimeout> | undefined;

/** Faces and licence plates in the bitmap, or null when they could not be checked. */
export function findPrivateBoxes(bitmap: ImageBitmap): Promise<Box[] | null> {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  worker ??= new Worker(new URL('./privacy.worker.ts', import.meta.url), { type: 'module' });
  const active = worker;
  const id = nextId++;
  pending++;
  clearTimeout(idle);
  return new Promise((resolve) => {
    const done = (boxes: Box[] | null) => {
      clearTimeout(timer);
      active.removeEventListener('message', onMessage);
      active.removeEventListener('error', onError);
      if (--pending === 0) {
        idle = setTimeout(() => {
          worker?.terminate();
          worker = null;
        }, IDLE_MS);
      }
      resolve(boxes);
    };
    const onMessage = (event: MessageEvent<{ id: number; boxes: Box[] | null }>) => {
      if (event.data.id === id) done(event.data.boxes);
    };
    const onError = () => {
      worker = null;
      done(null);
    };
    const timer = setTimeout(() => done(null), TIMEOUT_MS);
    active.addEventListener('message', onMessage);
    active.addEventListener('error', onError);
    active.postMessage({ id, bitmap }, [bitmap]);
  });
}
