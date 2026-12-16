import type { LatLon } from '../geo';

/** Decodes a Valhalla shape (Google polyline format with 6 digits of precision). */
export function decodePolyline(encoded: string, precision = 6): LatLon[] {
  const factor = 10 ** precision;
  const points: LatLon[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0;
      let shift = 0;
      let byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index < encoded.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta;
      else lon += delta;
    }
    points.push({ lat: lat / factor, lon: lon / factor });
  }
  return points;
}

/** Encodes points the same way, used by tests and the route cache. */
export function encodePolyline(points: LatLon[], precision = 6): string {
  const factor = 10 ** precision;
  let output = '';
  let prevLat = 0;
  let prevLon = 0;
  const encodeValue = (value: number) => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    while (v >= 0x20) {
      output += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    output += String.fromCharCode(v + 63);
  };
  for (const point of points) {
    const lat = Math.round(point.lat * factor);
    const lon = Math.round(point.lon * factor);
    encodeValue(lat - prevLat);
    encodeValue(lon - prevLon);
    prevLat = lat;
    prevLon = lon;
  }
  return output;
}
