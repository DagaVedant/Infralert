import { haversineM, type LatLon } from './geo';

/** A GPS fix can wander this far while the phone is still. */
const MIN_MOVE_M = 10;
/** Slower than this is standing still. */
const MIN_SPEED_KMH = 3.6;
/** A longer jump is a lost signal, not driving. */
const MAX_STEP_M = 500;

/** Adds up the distance driven without counting the GPS wobble of a parked car. */
export class TripDistance {
  private from: LatLon | null = null;

  /** Metres to add for this fix. 0 until the phone has really moved away from the last counted place. */
  step(here: LatLon, accuracyM: number | null, speedKmh: number | null): number {
    if (!this.from) {
      this.from = here;
      return 0;
    }
    if (speedKmh !== null && speedKmh < MIN_SPEED_KMH) return 0;
    const movedM = haversineM(this.from, here);
    if (movedM < Math.max(MIN_MOVE_M, accuracyM ?? 0)) return 0;
    this.from = here;
    return movedM < MAX_STEP_M ? movedM : 0;
  }

  reset(): void {
    this.from = null;
  }
}
