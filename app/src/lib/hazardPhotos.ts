import type { PhotoMeta } from '../../../packages/core/api.ts';

/**
 * Blurred hazard photos waiting to be sent, keyed by event id (issue #6). Only the
 * blurred JPEG from photoBlur.ts is ever stored. A photo is removed once it has
 * been uploaded, when its trip is discarded, or by Delete my data.
 */
const DATABASE_NAME = 'infralert-hazard-photos';
const STORE_NAME = 'photos';

export type StoredPhoto = { eventId: string; blob: Blob; meta: PhotoMeta };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: 'eventId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open photo storage'));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      const request = work(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error ?? new Error('Photo storage failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Photo storage was aborted'));
    });
  } finally {
    db.close();
  }
}

export async function savePhoto(photo: StoredPhoto): Promise<void> {
  await run('readwrite', (store) => store.put(photo));
}

export async function getPhoto(eventId: string): Promise<StoredPhoto | null> {
  try {
    return (await run<StoredPhoto | undefined>('readonly', (store) => store.get(eventId))) ?? null;
  } catch {
    return null;
  }
}

export async function deletePhoto(eventId: string): Promise<void> {
  await run('readwrite', (store) => store.delete(eventId)).catch(() => undefined);
}

export async function clearPhotos(): Promise<void> {
  await run('readwrite', (store) => store.clear()).catch(() => undefined);
}

/**
 * Sends each photo the server asked for to its one-time upload link, then removes
 * it from the phone. A failed upload keeps the photo; the hazard just has none.
 */
export async function uploadPhotos(
  uploads: readonly { clientId: string; uploadUrl: string }[],
  fetcher: typeof fetch = fetch,
): Promise<number> {
  let sent = 0;
  for (const { clientId, uploadUrl } of uploads) {
    const photo = await getPhoto(clientId);
    if (!photo) continue;
    try {
      const response = await fetcher(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': photo.meta.mimeType, 'x-upsert': 'true' },
        body: photo.blob,
      });
      if (!response.ok) continue;
      await deletePhoto(clientId);
      sent += 1;
    } catch {
      // offline or the link expired: the trip itself is already stored
    }
  }
  return sent;
}
