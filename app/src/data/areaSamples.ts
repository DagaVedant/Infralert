import { haversineM, type LatLon } from '../lib/geo';
import { strings } from '../strings';
import { sampleHazards } from './sampleHazards';
import type { Hazard } from './types';

// shortcut: the server only has sample data around Palo Alto, so the phone fills in other areas.
// Remove this file with SampleNote once real driver reports exist.

/** Where the sample hazards were made. They are moved from here to each area. */
const FROM = { lat: 37.4419, lon: -122.143 };
const CITIES = [
  [40.7549, -73.984], // New York
  [41.8819, -87.6278], // Chicago
  [34.0522, -118.2437], // Los Angeles
  [29.7604, -95.3698], // Houston
  [47.6062, -122.3321], // Seattle
  [42.3601, -71.0589], // Boston
  [33.749, -84.388], // Atlanta
  [39.7392, -104.9903], // Denver
] as const;
const PER_CITY = 12;
/** Fewer hazards than this within view of the phone and samples are added there. One report of your own is not a map. */
const ENOUGH = 5;
const NEARBY_M = 5_000;
/** Kept on the phone, so a hazard link does not carry where the phone was. */
const NEAR_KEY = 'infralert.sample.near';

export const isAreaSample = (id: string): boolean => id.includes('@');

function moved(hazard: Hazard, area: string, lat: number, lon: number): Hazard {
  const { distance_m: _distance, ...rest } = hazard;
  return {
    ...rest,
    id: `${hazard.id}@${area}`,
    lat: lat + hazard.lat - FROM.lat,
    lon: lon + hazard.lon - FROM.lon,
    // the street in the sample title is in Palo Alto
    title: strings.category[hazard.category],
  };
}

/** The hazards plus sample ones for large cities, and around the phone when little is near it. */
export function withAreaSamples(hazards: Hazard[], here: LatLon | null): Hazard[] {
  const out = [...hazards];
  if (here && hazards.filter((h) => haversineM(here, h) < NEARBY_M).length < ENOUGH) {
    localStorage.setItem(NEAR_KEY, `${here.lat.toFixed(3)},${here.lon.toFixed(3)}`);
    out.push(...sampleHazards.map((h) => moved(h, 'near', here.lat, here.lon)));
  }
  CITIES.forEach(([lat, lon], city) => {
    out.push(...sampleHazards.slice(0, PER_CITY).map((h) => moved(h, String(city), lat, lon)));
  });
  return out;
}

export function areaSample(id: string): Hazard | undefined {
  const [sample, area] = id.split('@');
  const at = area === 'near' ? localStorage.getItem(NEAR_KEY)?.split(',').map(Number) : CITIES[Number(area)];
  const hazard = sampleHazards.find((h) => h.id === sample);
  return hazard && area && at ? moved(hazard, area, at[0]!, at[1]!) : undefined;
}
