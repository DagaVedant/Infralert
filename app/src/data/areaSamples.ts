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
  [40.7357, -74.1724], // Newark
  [40.4862, -74.4518], // New Brunswick
  [40.3487, -74.659], // Princeton
  [40.2206, -74.7597], // Trenton
  [39.9449, -75.1053], // Camden
] as const;
/** One spot on a real road for each sample hazard, from US Census TIGER roads. */
const NJ_ROADS: readonly (readonly [number, number])[] = [
  // Monroe Township
  [40.33261, -74.41443], [40.33834, -74.4481], [40.31421, -74.4391], [40.34935, -74.42984],
  [40.32346, -74.43905], [40.32634, -74.42732], [40.34147, -74.421], [40.327, -74.40083],
  [40.32056, -74.44651], [40.34912, -74.44642], [40.35301, -74.43708], [40.31631, -74.4537],
  [40.34045, -74.41189], [40.32614, -74.45104], [40.34315, -74.42839], [40.31313, -74.41244],
  [40.32184, -74.41371], [40.35025, -74.41675], [40.33033, -74.45701], [40.33261, -74.44479],
  // Robbinsville
  [40.21178, -74.62798], [40.22977, -74.61554], [40.22818, -74.6369], [40.21989, -74.62753],
  [40.19985, -74.63359], [40.20636, -74.58687], [40.228, -74.62842], [40.22629, -74.60405],
  [40.2106, -74.64086], [40.20882, -74.59399], [40.21703, -74.64566], [40.20946, -74.60986],
  [40.20473, -74.63913], [40.20521, -74.60308], [40.23577, -74.60846], [40.21668, -74.61026],
  [40.19819, -74.60445], [40.23114, -74.59019], [40.19392, -74.61347], [40.22265, -74.62061],
];
const PER_CITY = 12;
/** Fewer hazards than this within view of the phone and samples are added there. One report of your own is not a map. */
const ENOUGH = 5;
const NEARBY_M = 5_000;
/** Kept on the phone, so a hazard link does not carry where the phone was. */
const NEAR_KEY = 'infralert.sample.near';

const njSamples = (): Hazard[] =>
  sampleHazards.map((h, i) => ({ ...moved(h, 'nj', 0, 0), lat: NJ_ROADS[i]![0], lon: NJ_ROADS[i]![1] }));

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

/** The hazards plus sample ones for New Jersey, large cities, and around the phone when little is near it. */
export function withAreaSamples(hazards: Hazard[], here: LatLon | null): Hazard[] {
  const out = [...hazards, ...njSamples()];
  if (here && out.filter((h) => haversineM(here, h) < NEARBY_M).length < ENOUGH) {
    localStorage.setItem(NEAR_KEY, `${here.lat.toFixed(3)},${here.lon.toFixed(3)}`);
    out.push(...sampleHazards.map((h) => moved(h, 'near', here.lat, here.lon)));
  }
  CITIES.forEach(([lat, lon], city) => {
    out.push(...sampleHazards.slice(0, PER_CITY).map((h) => moved(h, String(city), lat, lon)));
  });
  return out;
}

export function areaSample(id: string): Hazard | undefined {
  if (id.endsWith('@nj')) return njSamples().find((h) => h.id === id);
  const [sample, area] = id.split('@');
  const at = area === 'near' ? localStorage.getItem(NEAR_KEY)?.split(',').map(Number) : CITIES[Number(area)];
  const hazard = sampleHazards.find((h) => h.id === sample);
  return hazard && area && at ? moved(hazard, area, at[0]!, at[1]!) : undefined;
}
