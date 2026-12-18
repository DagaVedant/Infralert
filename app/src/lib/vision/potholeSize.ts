import type { PotholeSizeBand } from '../../data/types';
import type { CameraDetection } from './modelPostprocess';

/** driveCamera.ts asks for 640x480, so the frame is 4:3. */
const FRAME_ASPECT = 4 / 3;
/** Closer to the horizon than this and the road is too far away to measure. */
const MIN_DEPRESSION_RAD = (3 * Math.PI) / 180;
/** Beyond this distance a few pixels of error swamp the estimate. */
const MAX_DISTANCE_M = 25;
/** Rough width cut offs in metres. Estimate only, not a survey. */
const SMALL_MAX_M = 0.3;
const MEDIUM_MAX_M = 0.6;

export type PotholeSizeInputs = {
  box: CameraDetection['box'] | undefined;
  mountHeightCm: number;
  cameraFovDeg: number;
};

export type PotholeSize = { band: PotholeSizeBand; widthM: number | null };

const UNKNOWN: PotholeSize = { band: 'unknown', widthM: null };

/**
 * Rough pothole width from the box, assuming a level camera with the horizon
 * at the middle of the frame. Returns unknown when inputs are missing or the
 * box sits too close to the horizon to convert into a ground distance.
 */
export function estimatePotholeSize({ box, mountHeightCm, cameraFovDeg }: PotholeSizeInputs): PotholeSize {
  if (!box || !Number.isFinite(mountHeightCm) || mountHeightCm <= 0) return UNKNOWN;
  if (!Number.isFinite(cameraFovDeg) || cameraFovDeg <= 0 || cameraFovDeg >= 180) return UNKNOWN;
  if (![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) {
    return UNKNOWN;
  }

  const tanHalfV = Math.tan((cameraFovDeg * Math.PI) / 360);
  const bottom = box.y + box.height;
  const tanDepression = (bottom - 0.5) * 2 * tanHalfV;
  if (Math.atan(tanDepression) < MIN_DEPRESSION_RAD) return UNKNOWN;

  const distanceM = mountHeightCm / 100 / tanDepression;
  if (distanceM > MAX_DISTANCE_M) return UNKNOWN;

  const widthM = box.width * 2 * distanceM * tanHalfV * FRAME_ASPECT;
  const band: PotholeSizeBand = widthM < SMALL_MAX_M ? 'small' : widthM < MEDIUM_MAX_M ? 'medium' : 'large';
  return { band, widthM };
}
