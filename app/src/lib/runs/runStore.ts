import type { RecordedRun } from './run';
import { runSizeBytes } from './run';

/**
 * Recorded runs live in IndexedDB on this phone (spec 17.1) until deleted.
 * Without IndexedDB (some private windows) they are kept for this visit only.
 */
const DATABASE_NAME = 'infralert-runs';
const STORE_NAME = 'runs';
export const RUNS_CHANGED = 'infralert:runs';

const INDEX_KEY = 'infralert.runs.index';
const memory = new Map<string, RecordedRun>();

/** Ids of saved runs, kept in localStorage so a screen knows at once whether a run exists. */
function readIndex(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(INDEX_KEY) ?? '[]') as unknown;
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function writeIndex(ids: string[]): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // the index only speeds up the not-found case
  }
}

export function hasRun(id: string): boolean {
  return readIndex().includes(id);
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open the runs database'));
    request.onblocked = () => reject(new Error('The runs database is blocked'));
  });
}

async function withStore<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase();
  if (!database) throw new Error('no database');
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const request = use(transaction.objectStore(STORE_NAME));
    transaction.oncomplete = () => {
      database.close();
      resolve(request.result);
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error('Runs database error'));
    };
    transaction.onabort = transaction.onerror;
  });
}

const hasDatabase = () => typeof indexedDB !== 'undefined';
const changed = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(RUNS_CHANGED));
};

export async function listRuns(): Promise<RecordedRun[]> {
  const runs = hasDatabase()
    ? await withStore('readonly', (store) => store.getAll() as IDBRequest<RecordedRun[]>)
    : [...memory.values()];
  return runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function getRun(id: string): Promise<RecordedRun | null> {
  if (!hasDatabase()) return memory.get(id) ?? null;
  return (await withStore('readonly', (store) => store.get(id) as IDBRequest<RecordedRun | undefined>)) ?? null;
}

export async function deleteRun(id: string): Promise<void> {
  if (hasDatabase()) await withStore('readwrite', (store) => store.delete(id));
  else memory.delete(id);
  writeIndex(readIndex().filter((known) => known !== id));
  changed();
}

export async function clearRuns(): Promise<void> {
  if (hasDatabase()) await withStore('readwrite', (store) => store.clear());
  else memory.clear();
  writeIndex([]);
  changed();
}

/**
 * Saves a run, then deletes the oldest other runs while all runs together are
 * over the storage cap from Settings. Returns the names of deleted runs.
 */
export async function saveRun(run: RecordedRun, capBytes = Infinity): Promise<string[]> {
  if (hasDatabase()) await withStore('readwrite', (store) => store.put(run, run.id));
  else memory.set(run.id, run);
  writeIndex([...readIndex(), run.id]);
  const removed: string[] = [];
  const runs = await listRuns();
  let total = runs.reduce((sum, r) => sum + runSizeBytes(r), 0);
  for (const old of [...runs].reverse()) {
    if (total <= capBytes) break;
    if (old.id === run.id) continue;
    await deleteRun(old.id);
    total -= runSizeBytes(old);
    removed.push(old.name);
  }
  changed();
  return removed;
}
