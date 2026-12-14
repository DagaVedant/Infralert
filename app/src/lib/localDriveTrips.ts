import type { Trip } from '../data/types';

const KEY_PREFIX = 'infralert.drive.trip.';

export class LocalTripError extends Error {
  constructor(operation: 'read' | 'save' | 'clear', cause?: unknown) {
    super(
      operation === 'clear'
        ? 'Could not clear saved trips on this device.'
        : `Could not ${operation} this trip on this device.`,
    );
    this.name = 'LocalTripError';
    this.cause = cause;
  }
}

function isTrip(value: unknown, id: string): value is Trip {
  if (typeof value !== 'object' || value === null) return false;
  const trip = value as Partial<Trip>;
  return (
    trip.id === id &&
    typeof trip.started_at === 'string' &&
    Array.isArray(trip.events) &&
    typeof trip.duration_s === 'number' &&
    (trip.vehicle === 'car' || trip.vehicle === 'bike' || trip.vehicle === 'walk' || trip.vehicle === 'bench')
  );
}

export function saveLocalTrip(trip: Trip): void {
  try {
    localStorage.setItem(`${KEY_PREFIX}${trip.id}`, JSON.stringify(trip));
  } catch (error) {
    throw new LocalTripError('save', error);
  }
}

export function getLocalTrip(id: string): Trip | null {
  let serialized: string | null;
  try {
    serialized = localStorage.getItem(`${KEY_PREFIX}${id}`);
  } catch (error) {
    throw new LocalTripError('read', error);
  }
  if (serialized === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch (error) {
    throw new LocalTripError('read', error);
  }
  if (!isTrip(parsed, id)) throw new LocalTripError('read');
  return parsed;
}

/** Remove every locally saved drive trip (including GPS points). */
export function clearLocalTrips(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch (error) {
    throw new LocalTripError('clear', error);
  }
}
