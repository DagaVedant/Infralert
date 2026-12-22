import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLIP_MAX_AGE_MS, deleteTripClip, getTripClip, pruneTripClips, saveTripClip, TripClipStorageError } from '../../../../app/src/lib/tripClips';

function createIndexedDbFake(): IDBFactory {
  const clips = new Map<string, unknown>();
  const database = {
    objectStoreNames: { contains: () => true },
    createObjectStore: vi.fn(),
    close: vi.fn(),
    transaction: () => {
      const transaction: Record<string, unknown> = {};
      const requestFor = <T>(action: () => T): IDBRequest<T> => {
        const request = {} as IDBRequest<T>;
        setTimeout(() => {
          Object.assign(request, { result: action() });
          request.onsuccess?.(new Event('success'));
          setTimeout(() => (transaction.oncomplete as (() => void) | undefined)?.(), 0);
        }, 0);
        return request;
      };
      transaction.objectStore = () => ({
        put: (clip: unknown, eventId: string) => requestFor(() => {
          clips.set(eventId, clip);
          return eventId;
        }),
        get: (eventId: string) => requestFor(() => clips.get(eventId)),
        getAll: () => requestFor(() => [...clips.values()]),
        getAllKeys: () => requestFor(() => [...clips.keys()]),
        delete: (eventId: string) => requestFor(() => {
          clips.delete(eventId);
          return undefined;
        }),
        clear: () => requestFor(() => {
          clips.clear();
          return undefined;
        }),
      });
      return transaction as unknown as IDBTransaction;
    },
  };

  return {
    open: () => {
      const request = {} as IDBOpenDBRequest;
      queueMicrotask(() => {
        Object.assign(request, { result: database });
        request.onsuccess?.(new Event('success'));
      });
      return request;
    },
  } as unknown as IDBFactory;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('local trip clips', () => {
  it('saves, reads, and deletes clips in IndexedDB', async () => {
    vi.stubGlobal('indexedDB', createIndexedDbFake());
    const clip = new Blob(['short local event video'], { type: 'video/webm' });

    await saveTripClip('event-1', clip);
    await expect(getTripClip('event-1')).resolves.toBe(clip);
    await deleteTripClip('event-1');
    await expect(getTripClip('event-1')).resolves.toBeNull();
  });

  it('removes clips past 14 days and the oldest ones over the cap (#186)', async () => {
    vi.stubGlobal('indexedDB', createIndexedDbFake());
    const clock = vi.spyOn(Date, 'now');
    for (const [id, at] of [['expired', 0], ['older', CLIP_MAX_AGE_MS], ['newer', CLIP_MAX_AGE_MS + 1]] as const) {
      clock.mockReturnValue(at);
      await saveTripClip(id, new Blob(['12345']));
    }
    clock.mockRestore();

    await pruneTripClips(CLIP_MAX_AGE_MS + 2);
    await expect(getTripClip('expired')).resolves.toBeNull();
    await expect(getTripClip('older')).resolves.not.toBeNull();

    await pruneTripClips(CLIP_MAX_AGE_MS + 2, 7);
    await expect(getTripClip('older')).resolves.toBeNull();
    await expect(getTripClip('newer')).resolves.not.toBeNull();
  });

  it('surfaces unavailable local storage as a typed error', async () => {
    vi.stubGlobal('indexedDB', undefined);

    await expect(getTripClip('event-1')).rejects.toMatchObject({
      name: 'TripClipStorageError',
      operation: 'get',
    } satisfies Partial<TripClipStorageError>);
  });
});
