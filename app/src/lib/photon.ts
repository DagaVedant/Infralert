/**
 * Photon (photon.komoot.io): free OpenStreetMap search and reverse geocoding.
 * No API key. Only the coordinates or the typed text are sent.
 */
const PHOTON_URL = 'https://photon.komoot.io';
const TIMEOUT_MS = 10_000;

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
