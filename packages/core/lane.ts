import { PARAMS, type Lane } from "./params.ts";

export interface LaneReport {
  deviceId: string;
  lane: Lane | null;
}

/**
 * Spec 30.1: a lane is spoken only when at least 2 devices agree AND they are a
 * majority of the devices that reported a known lane. A wrong lane is worse than
 * no lane, so anything else gives null.
 * Each device counts once, with its most common known lane (a tie inside one
 * device means that device is unsure and does not vote).
 */
export function agreedLane(reports: readonly LaneReport[]): { lane: Lane | null; devices: number } {
  const perDevice = new Map<string, Map<Lane, number>>();
  for (const report of reports) {
    if (report.lane === null || report.lane === "unknown") continue;
    const counts = perDevice.get(report.deviceId) ?? new Map<Lane, number>();
    counts.set(report.lane, (counts.get(report.lane) ?? 0) + 1);
    perDevice.set(report.deviceId, counts);
  }
  const votes = new Map<Lane, number>();
  let voters = 0;
  for (const counts of perDevice.values()) {
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    if (sorted.length > 1 && sorted[0][1] === sorted[1][1]) continue;
    votes.set(sorted[0][0], (votes.get(sorted[0][0]) ?? 0) + 1);
    voters++;
  }
  const [best] = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  if (!best) return { lane: null, devices: 0 };
  const [lane, devices] = best;
  if (devices >= PARAMS.laneMinDevices && devices * 2 > voters) return { lane, devices };
  return { lane: null, devices };
}
