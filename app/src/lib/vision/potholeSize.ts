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
  /** How far the camera points below the horizon. 0 (level) when the phone does not report it. */
  tiltDownDeg?: number;
};

export type PotholeSize = { band: PotholeSizeBand; widthM: number | null };

const UNKNOWN: PotholeSize = { band: 'unknown', widthM: null };

/**
 * Camera angle below the horizon from DeviceOrientation beta and gamma. The back
 * camera looks along the device -z axis, so this holds in portrait and landscape.
 */
export function cameraTiltDownDeg(beta: number, gamma: number): number {
  const down = Math.cos((beta * Math.PI) / 180) * Math.cos((gamma * Math.PI) / 180);
  return (Math.asin(Math.max(-1, Math.min(1, down))) * 180) / Math.PI;
}

/**
 * Rough pothole width from the box and the camera tilt. Returns unknown when inputs are missing or the
 * box sits too close to the horizon to convert into a ground distance.
 */
export function estimatePotholeSize(inputs: PotholeSizeInputs): PotholeSize {
  const { box, mountHeightCm, cameraFovDeg, tiltDownDeg = 0 } = inputs;
  if (!Number.isFinite(tiltDownDeg)) return UNKNOWN;
  if (!box || !Number.isFinite(mountHeightCm) || mountHeightCm <= 0) return UNKNOWN;
  if (!Number.isFinite(cameraFovDeg) || cameraFovDeg <= 0 || cameraFovDeg >= 180) return UNKNOWN;
  if (![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) {
    return UNKNOWN;
  }

  const tanHalfV = Math.tan((cameraFovDeg * Math.PI) / 360);
  const bottom = box.y + box.height;
  const offset = (bottom - 0.5) * 2 * tanHalfV;
  const tilt = (tiltDownDeg * Math.PI) / 180;
  if (tilt + Math.atan(offset) < MIN_DEPRESSION_RAD) return UNKNOWN;

  // distance along the camera axis; equals height / offset when level
  const distanceM = mountHeightCm / 100 / (Math.sin(tilt) + offset * Math.cos(tilt));
  if (!(distanceM > 0)) return UNKNOWN;
  if (distanceM > MAX_DISTANCE_M) return UNKNOWN;

  const widthM = box.width * 2 * distanceM * tanHalfV * FRAME_ASPECT;
  const band: PotholeSizeBand = widthM < SMALL_MAX_M ? 'small' : widthM < MEDIUM_MAX_M ? 'medium' : 'large';
  return { band, widthM };
}
