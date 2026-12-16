import type { Vehicle } from '../../data/types';

export function isVehicle(value: unknown): value is Vehicle {
  return value === 'car' || value === 'bike' || value === 'walk' || value === 'bench';
}
