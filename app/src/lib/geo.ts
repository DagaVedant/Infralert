/** Small geometry helpers on a spherical earth. Distances in metres, angles in degrees. */
const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

export type LatLon = { lat: number; lon: number };

export function haversineM(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, 0 to 360, clockwise from north. */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Smallest difference between two headings, 0 to 180. */
export function headingDiffDeg(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 360) % 360);
  return diff > 180 ? 360 - diff : diff;
}

/** Shortest distance from p to the segment a-b, using a local flat-earth projection. */
export function distanceToSegmentM(p: LatLon, a: LatLon, b: LatLon): { distanceM: number; t: number } {
  const metresPerDegLat = 111_320;
  const metresPerDegLon = 111_320 * Math.cos(toRad(p.lat));
  const ax = (a.lon - p.lon) * metresPerDegLon;
  const ay = (a.lat - p.lat) * metresPerDegLat;
  const bx = (b.lon - p.lon) * metresPerDegLon;
  const by = (b.lat - p.lat) * metresPerDegLat;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return { distanceM: Math.sqrt(cx * cx + cy * cy), t };
}
