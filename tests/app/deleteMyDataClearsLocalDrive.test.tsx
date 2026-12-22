// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as backend from '../../app/src/lib/backend';
import { saveLocalTrip } from '../../app/src/lib/localDriveTrips';
import { saveTripClip } from '../../app/src/lib/tripClips';
import { SettingsScreen } from '../../app/src/screens/SettingsScreen';
import { strings } from '../../app/src/strings';
import type { Trip } from '../../app/src/data/types';

const server = vi.hoisted(() => ({ configured: false }));
vi.mock('../../app/src/lib/backend', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../app/src/lib/backend')>()),
  get backendConfigured() {
    return server.configured;
  },
}));

const trip: Trip = {
  id: 'trip-delete-1',
  started_at: '2026-01-01T00:00:00.000Z',
  vehicle: 'car',
  imu_active: true,
  camera_active: true,
  mount_shifts: 0,
  paused_s: 0,
  duration_s: 2,
  passes: 0,
  events: [],
};

function createIndexedDbFake(): IDBFactory {
  const clips = new Map<string, Blob>();
  const database = {
    objectStoreNames: { contains: () => true },
    createObjectStore: vi.fn(),
    close: vi.fn(),
    transaction: () => {
      const transaction: Record<string, unknown> = {};
      const requestFor = <T,>(action: () => T): IDBRequest<T> => {
        const request = {} as IDBRequest<T>;
        setTimeout(() => {
          Object.assign(request, { result: action() });
          request.onsuccess?.(new Event('success'));
          setTimeout(() => (transaction.oncomplete as (() => void) | undefined)?.(), 0);
        }, 0);
        return request;
      };
      transaction.objectStore = () => ({
        put: (clip: Blob, eventId: string) => requestFor(() => {
          clips.set(eventId, clip);
          return eventId;
        }),
        get: (eventId: string) => requestFor(() => clips.get(eventId)),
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

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('indexedDB', createIndexedDbFake());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('clears local drive trips and clips when Delete my data is confirmed', async () => {
  saveLocalTrip(trip);
  await saveTripClip('event-1', new Blob(['clip'], { type: 'video/webm' }));
  expect(localStorage.getItem('infralert.drive.trip.trip-delete-1')).not.toBeNull();

  render(
    <MemoryRouter>
      <SettingsScreen />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByText(strings.settings.deleteMyData));
  fireEvent.click(screen.getByRole('button', { name: strings.settings.deleteConfirmAction }));

  await waitFor(() => {
    expect(localStorage.getItem('infralert.drive.trip.trip-delete-1')).toBeNull();
  });
  expect(await screen.findByText(strings.settings.deleteSuccess)).toBeTruthy();
});

it('clears local data and says so when sign-out fails after the server delete (#182)', async () => {
  server.configured = true;
  vi.spyOn(backend, 'deleteMyData').mockResolvedValue({ signedOut: false });
  saveLocalTrip(trip);
  render(
    <MemoryRouter>
      <SettingsScreen />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByText(strings.settings.deleteMyData));
  fireEvent.click(screen.getByRole('button', { name: strings.settings.deleteConfirmAction }));

  expect(await screen.findByText(strings.settings.deleteSignOutFailed)).toBeTruthy();
  expect(localStorage.getItem('infralert.drive.trip.trip-delete-1')).toBeNull();
});
