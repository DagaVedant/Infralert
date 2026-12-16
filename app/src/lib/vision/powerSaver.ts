export const NORMAL_FRAME_MS = 500;
export const SAVER_FRAME_MS = 1500;

type PowerInput = {
  speedKmh: number | null;
  batteryLevel: number | null;
  charging: boolean | null;
};

/** Slower frames when the car is stopped or the battery is low and not charging. Web pages cannot read phone heat, so low battery is the stand-in. */
export function frameIntervalMs({ speedKmh, batteryLevel, charging }: PowerInput): number {
  const stopped = speedKmh !== null && speedKmh < 3;
  const lowBattery = batteryLevel !== null && batteryLevel <= 0.2 && charging === false;
  return stopped || lowBattery ? SAVER_FRAME_MS : NORMAL_FRAME_MS;
}
