const DATABASE_NAME = 'infralert-local-clips';
const DATABASE_VERSION = 1;
const STORE_NAME = 'clips';

/** Spec 16.3: event clips are kept 14 days and take at most 200 MB together. */
export const CLIP_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
export const CLIP_CAP_BYTES = 200 * 1024 * 1024;

/** Clips saved before sizes and times were recorded are a bare Blob. */
type ClipRecord = { clip: Blob; savedAt: number; size: number };
const record = (clip: Blob, savedAt = Date.now()): ClipRecord => ({ clip, savedAt, size: clip.size });

export type TripClipOperation = 'save' | 'get' | 'delete' | 'clear';

export class TripClipStorageError extends Error {
  readonly operation: TripClipOperation;
  readonly cause: unknown;

  constructor(operation: TripClipOperation, cause?: unknown) {
    super(`Could not ${operation} the local event clip.`);
    this.name = 'TripClipStorageError';
    this.operation = operation;
    this.cause = cause;
  }
}

function asStorageError(operation: TripClipOperation, cause: unknown): TripClipStorageError {
  return cause instanceof TripClipStorageError
    ? cause
    : new TripClipStorageError(operation, cause);
}

function openDatabase(operation: TripClipOperation): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new TripClipStorageError(operation, new Error('IndexedDB is unavailable.')));
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    } catch (error) {
      reject(asStorageError(operation, error));
      return;
    }

    let settled = false;
    request.onupgradeneeded = () => {
      try {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME);
        }
      } catch (error) {
        settled = true;
        reject(asStorageError(operation, error));
        request.transaction?.abort();
      }
    };
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      resolve(request.result);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(asStorageError(operation, request.error));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new TripClipStorageError(operation, new Error('The local clip database is blocked.')));
    };
  });
}

function runTransaction<T>(
  operation: TripClipOperation,
  mode: IDBTransactionMode,
  requestFor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDatabase(operation).then((database) => new Promise((resolve, reject) => {
    let transaction: IDBTransaction;
    let request: IDBRequest<T>;
    try {
      transaction = database.transaction(STORE_NAME, mode);
      request = requestFor(transaction.objectStore(STORE_NAME));
    } catch (error) {
      database.close();
      reject(asStorageError(operation, error));
      return;
    }

    let result: T;
    let hasResult = false;
    let settled = false;
    const fail = (cause: unknown) => {
      if (settled) return;
      settled = true;
      database.close();
      reject(asStorageError(operation, cause));
    };

    request.onsuccess = () => {
      result = request.result;
      hasResult = true;
    };
    transaction.oncomplete = () => {
      if (settled) return;
      settled = true;
      database.close();
      if (hasResult) resolve(result);
      else reject(new TripClipStorageError(operation));
    };
    transaction.onerror = () => fail(transaction.error);
    transaction.onabort = () => fail(transaction.error);
  }));
}

/** Save a short event clip in this browser's local IndexedDB store. */
export function saveTripClip(eventId: string, clip: Blob): Promise<void> {
  return runTransaction('save', 'readwrite', (store) => store.put(record(clip), eventId))
    // a failed cleanup must not report the new clip as unsaved
    .then(() => pruneTripClips().catch(() => undefined))
    .catch((error: unknown) => {
      throw asStorageError('save', error);
    });
}

/** Return the locally saved clip for an event, or null when no clip is stored. */
export function getTripClip(eventId: string): Promise<Blob | null> {
  return runTransaction<Blob | ClipRecord | undefined>('get', 'readonly', (store) => store.get(eventId))
    .then((stored) => (stored instanceof Blob ? stored : stored?.clip ?? null))
    .catch((error: unknown) => {
      throw asStorageError('get', error);
    });
}

/** Removes clips past 14 days, then the oldest ones until the rest fit under the cap. */
export async function pruneTripClips(now = Date.now(), capBytes = CLIP_CAP_BYTES): Promise<void> {
  const keys = await runTransaction('delete', 'readonly', (store) => store.getAllKeys());
  const values: (Blob | ClipRecord)[] = await runTransaction('delete', 'readonly', (store) => store.getAll());
  const clips: { key: IDBValidKey; savedAt: number; size: number }[] = [];
  for (const [i, value] of values.entries()) {
    const key = keys[i]!;
    if (value instanceof Blob) {
      // age unknown, so its 14 days start now
      await runTransaction('save', 'readwrite', (store) => store.put(record(value, now), key));
      clips.push({ key, savedAt: now, size: value.size });
    } else {
      clips.push({ key, savedAt: value.savedAt, size: value.size });
    }
  }
  let total = 0;
  for (const clip of clips.sort((a, b) => b.savedAt - a.savedAt)) {
    total += clip.size;
    if (now - clip.savedAt > CLIP_MAX_AGE_MS || total > capBytes) {
      await runTransaction('delete', 'readwrite', (store) => store.delete(clip.key));
    }
  }
}

/** Remove the locally saved clip for an event. */
export function deleteTripClip(eventId: string): Promise<void> {
  return runTransaction('delete', 'readwrite', (store) => store.delete(eventId))
    .then(() => undefined)
    .catch((error: unknown) => {
      throw asStorageError('delete', error);
    });
}

/** Remove every locally saved event clip. */
export function clearAllTripClips(): Promise<void> {
  return runTransaction('clear', 'readwrite', (store) => store.clear())
    .then(() => undefined)
    .catch((error: unknown) => {
      throw asStorageError('clear', error);
    });
}
