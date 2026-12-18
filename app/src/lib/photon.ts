/**
 * Photon (photon.komoot.io): free OpenStreetMap search and reverse geocoding.
 * No API key. Only the coordinates or the typed text are sent.
 */
import { getSettings } from './settings';

const PHOTON_URL = 'https://photon.komoot.io';
const TIMEOUT_MS = 10_000;

export type PhotonPlace = {
  name: string;
  detail: string;
  lat: number;
  lon: number;
};

type PhotonProperties = {
  name?: string;
  street?: string;
  housenumber?: string;
  city?: string;
  district?: string;
  county?: string;
  state?: string;
  country?: string;
  type?: string;
};

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: PhotonProperties;
};

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), TIMEOUT_MS);
  signal?.addEventListener('abort', () => controller.abort(), { once: true });
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Place lookup failed (${response.status})`);
    return await response.json();
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function features(body: unknown): PhotonFeature[] {
  if (typeof body !== 'object' || body === null) return [];
  const list = (body as { features?: unknown }).features;
  return Array.isArray(list) ? (list as PhotonFeature[]) : [];
}

/** The road name at a point, or null when Photon does not know one. */
export function roadNameFrom(properties: PhotonProperties | undefined): string | null {
  if (!properties) return null;
  const road = properties.street ?? (properties.type === 'street' ? properties.name : undefined) ?? properties.name;
  if (!road) return null;
  const place = properties.city ?? properties.district ?? properties.county;
  return place && place !== road ? `${road}, ${place}` : road;
}

export async function reverseRoadName(lat: number, lon: number, signal?: AbortSignal): Promise<string | null> {
  const url = `${PHOTON_URL}/reverse?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&limit=1`;
  const [first] = features(await getJson(url, signal));
  return roadNameFrom(first?.properties);
}

export function placeFrom(feature: PhotonFeature): PhotonPlace | null {
  const coordinates = feature.geometry?.coordinates;
  const props = feature.properties ?? {};
  if (!coordinates || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) return null;
  const street = props.street ? `${props.street}${props.housenumber ? ` ${props.housenumber}` : ''}` : null;
  const name = props.name ?? street ?? props.city ?? 'Unnamed place';
  const detail = [street && street !== name ? street : null, props.city ?? props.district, props.state, props.country]
    .filter((part): part is string => Boolean(part))
    .join(', ');
  return { name, detail, lon: coordinates[0], lat: coordinates[1] };
}

export async function searchPlaces(
  query: string,
  near?: { lat: number; lon: number } | null,
  signal?: AbortSignal,
): Promise<PhotonPlace[]> {
  const text = query.trim();
  if (text.length < 3) return [];
  const bias = near ? `&lat=${near.lat.toFixed(4)}&lon=${near.lon.toFixed(4)}` : '';
  const url = `${PHOTON_URL}/api/?q=${encodeURIComponent(text)}&limit=6&lang=${getSettings().language}${bias}`;
  return features(await getJson(url, signal))
    .map(placeFrom)
    .filter((place): place is PhotonPlace => place !== null);
}
