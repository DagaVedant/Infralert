import { PARAMS } from "./params.ts";

export interface Point {
  lat: number;
  lon: number;
}

export interface ClusterHazard extends Point {
  id: number;
  category: string;
  heading: number | null;
  status: string;
  lastSeenMs: number;
}

export interface ClusterEvent extends Point {
  category: string;
  heading: number | null;
  recordedAtMs: number;
  shape?: string;
}

const radians = (degrees: number) => degrees * Math.PI / 180;

export function distanceMeters(a: Point, b: Point): number {
  const lat1 = radians(a.lat);
  const lat2 = radians(b.lat);
  const dLat = lat2 - lat1;
  const dLon = radians(b.lon - a.lon);
  const haversine = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function headingDifference(a: number | null, b: number | null): number {
  if (a === null || b === null) return 0;
  const difference = Math.abs(((a - b) % 360 + 360) % 360);
  return Math.min(difference, 360 - difference);
}

export function nearestAttachableHazard(
  event: ClusterEvent,
  hazards: readonly ClusterHazard[],
  nowMs = event.recordedAtMs
): ClusterHazard | undefined {
  return hazards
    .filter((hazard) =>
      hazard.category === event.category &&
      (hazard.status === "confirmed" || hazard.status === "possibly_fixed" ||
        (hazard.status === "candidate" && nowMs - hazard.lastSeenMs <= PARAMS.candidateMaxAgeMs)) &&
      distanceMeters(event, hazard) <= PARAMS.clusterRadiusM &&
      headingDifference(event.heading, hazard.heading) <= PARAMS.headingToleranceDeg
    )
    .sort((a, b) => distanceMeters(event, a) - distanceMeters(event, b) || a.id - b.id)[0];
}

export function shouldAttachEvent(event: ClusterEvent, hazard: ClusterHazard, nowMs = event.recordedAtMs): boolean {
  return event.shape !== "bump" &&
    nearestAttachableHazard(event, [hazard], nowMs) !== undefined;
}

export function chooseMergeWinner(a: ClusterHazard, b: ClusterHazard): ClusterHazard {
  if (a.status === "confirmed" && b.status !== "confirmed") return a;
  if (b.status === "confirmed" && a.status !== "confirmed") return b;
  return a.id < b.id ? a : b;
}

export function isTwinHazard(a: ClusterHazard, b: ClusterHazard): boolean {
  return a.id !== b.id && a.category === b.category &&
    distanceMeters(a, b) <= PARAMS.clusterRadiusM &&
    headingDifference(a.heading, b.heading) <= PARAMS.headingToleranceDeg &&
    ["candidate", "confirmed", "possibly_fixed"].includes(a.status) &&
    ["candidate", "confirmed", "possibly_fixed"].includes(b.status);
}
