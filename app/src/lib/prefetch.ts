import faceUrl from '../../../model/artifacts/face_detection_yunet_2023mar.onnx?url';
import plateUrl from '../../../model/artifacts/infralert_blur_y11n_640_fp16.onnx?url';
import detectorUrl from '../../../model/artifacts/infralert_y11s_fp16.onnx?url';
import wasmMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';

/** Smallest first, so photo blur is ready soonest. The runtime is shared by every model. */
const FILES = [faceUrl, plateUrl, wasmMjsUrl, wasmUrl, detectorUrl];

type Connection = { saveData?: boolean; type?: string; effectiveType?: string };

/** Not every browser reports this (Safari does not), so unknown counts as fine. */
export function connectionAllows(connection: Connection | undefined): boolean {
  if (!connection) return true;
  if (connection.saveData || connection.type === 'cellular') return false;
  return !connection.effectiveType || connection.effectiveType === '4g';
}

/**
 * Fetches the camera and blur models once the app has settled, one at a time and at low
 * priority, so the first drive or report does not wait on them. The service worker keeps
 * them. Nothing is loaded into memory here.
 */
export async function prefetchModels(delayMs = 5000): Promise<void> {
  const connection = (navigator as { connection?: Connection }).connection;
  if (!('serviceWorker' in navigator) || !connectionAllows(connection)) return;
  await navigator.serviceWorker.ready;
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  // only a controlled page has its fetches cached
  if (!navigator.serviceWorker.controller) return;
  for (const url of FILES) {
    if (await caches.match(url, { cacheName: 'inference-assets-v2' })) continue;
    const response = await fetch(url, { priority: 'low' } as RequestInit);
    // reading to the end finishes this file before the next one starts
    await response.arrayBuffer();
  }
}
