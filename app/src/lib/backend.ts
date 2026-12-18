import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Hazard, HazardCategory, HazardStatus, Severity } from '../data/types';
import type { SegmentRequest } from '../../../packages/core/api.ts';
import type { RoadCell } from './roadSegments';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const backendConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (!backendConfigured) throw new Error('Backend is not configured');
  client ??= createClient(supabaseUrl, supabaseAnonKey);
  return client;
}

async function authHeaders(required: boolean): Promise<HeadersInit> {
  const headers: Record<string, string> = { apikey: supabaseAnonKey };
  const supabase = getClient();
  let { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(`Could not read the sign-in session: ${error.message}`);
  if (required && !data.session) {
    ({ data, error } = await supabase.auth.signInAnonymously());
    if (error || !data.session) {
      throw new Error(`Could not start an anonymous session: ${error?.message ?? 'no session returned'}`);
    }
  }
  if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
  return headers;
}

const REQUEST_TIMEOUT_MS = 30_000;

async function request<T>(
  path: string,
  init: RequestInit = {},
  authenticated = false,
): Promise<T> {
  const headers = new Headers(await authHeaders(authenticated));
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  if (init.signal) {
    if (init.signal.aborted) controller.abort(init.signal.reason);
    else {
      init.signal.addEventListener('abort', () => controller.abort(init.signal?.reason), {
        once: true,
      });
    }
  }
  try {
    const response = await fetch(`${supabaseUrl.replace(/\/$/, '')}/functions/v1/${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new Error(response.ok ? 'Backend returned invalid JSON' : `Request failed (${response.status})`);
    }
    if (!response.ok) {
      const message =
        typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
          ? body.error
          : `Request failed (${response.status})`;
      throw new Error(message);
    }
    return body as T;
  } catch (error) {
    if (
      (error instanceof DOMException && error.name === 'AbortError') ||
      (error instanceof Error && error.name === 'AbortError')
    ) {
      throw new Error('Request timed out');
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

type HazardSummary = {
  id: number;
  category: HazardCategory;
  status: HazardStatus;
  severity: Severity | null;
  severityScore?: number | null;
  lat: number;
  lon: number;
  heading: number | null;
  trips: number;
  devices: number;
  firstSeen: string;
  lastSeen: string;
  aiVerified: boolean;
  mine: boolean;
};

type HazardDetailResponse = HazardSummary & {
  score: number;
  scoreParts: Hazard['score_parts'];
  photoUrl: string | null;
  confirmedAt: string | null;
  merges: { gone: number; mergedAt: string }[];
  statusHistory: { from: HazardStatus | null; to: HazardStatus; note: string | null; changedAt: string }[];
};

const emptyScoreParts: Hazard['score_parts'] = {
  model: 0,
  crowd: 0,
  shape: 0,
  recency: 0,
};

function toHazard(row: HazardSummary, detail?: HazardDetailResponse): Hazard {
  return {
    id: String(row.id),
    category: row.category,
    lat: row.lat,
    lon: row.lon,
    heading: row.heading,
    status: row.status,
    score: detail?.score ?? 0,
    score_parts: detail?.scoreParts ?? emptyScoreParts,
    severity: row.severity,
    severity_score: row.severityScore ?? null,
    trips: row.trips,
    devices: row.devices,
    hits: 0,
    first_seen: row.firstSeen,
    last_seen: row.lastSeen,
    confirmed_at: detail?.confirmedAt ?? null,
    status_note: null,
    ai_verified: row.aiVerified,
    title: `${row.category[0]?.toUpperCase()}${row.category.slice(1)} #${row.id}`,
    mine: row.mine,
    merge_history: detail?.merges.length
      ? `Merged from ${detail.merges.length} nearby report${detail.merges.length === 1 ? '' : 's'}`
      : undefined,
    photo_url: detail?.photoUrl ?? undefined,
    status_history: detail?.statusHistory.map((change) => ({
      from: change.from,
      to: change.to,
      note: change.note,
      changed_at: change.changedAt,
    })),
  };
}

export async function fetchHazards(): Promise<Hazard[]> {
  const rows = await request<HazardSummary[]>('hazards');
  if (!Array.isArray(rows)) throw new Error('Hazard list response was invalid');
  return rows.map((row) => toHazard(row));
}

/** Days from first seen to fixed for each hazard the crews have marked fixed. */
export async function fetchFixedDays(): Promise<number[]> {
  const body = await request<{ fixedDays: number[] }>('crew-stats');
  if (!body || !Array.isArray(body.fixedDays)) throw new Error('Crew stats response was invalid');
  return body.fixedDays;
}

export async function fetchHazard(id: string): Promise<Hazard> {
  const detail = await request<HazardDetailResponse>(`hazard?id=${encodeURIComponent(id)}`);
  return toHazard(detail, detail);
}

export async function submitVote(
  hazardId: number,
  vote: 'still_there' | 'fixed' | 'not_pothole',
): Promise<Partial<HazardSummary>> {
  return request<Partial<HazardSummary>>(
    'vote',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hazardId, vote }),
    },
    true,
  );
}

export async function submitReport(input: {
  category: HazardCategory;
  lat: number;
  lon: number;
  approxLocation: boolean;
  notes: string;
  sameAsHazardId?: number;
  recurrenceOf?: number;
  clientId?: string;
}): Promise<{ reportId: string; hazardId: number }> {
  const { clientId = crypto.randomUUID(), ...rest } = input;
  return request(
    'report',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId,
        ...rest,
        hasPhoto: false,
      }),
    },
    true,
  );
}

export type IngestResult = {
  accepted: number;
  duplicates: number;
  results: { clientId: string; hazardId: number | null; outcome: string }[];
};

/** Sends one trip's kept events (spec 11.1). Re-sending the same events is safe. */
export async function submitTrip(body: unknown): Promise<IngestResult> {
  return request<IngestResult>(
    'ingest',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    true,
  );
}

export async function submitRoadSegments(body: SegmentRequest): Promise<{ accepted: number }> {
  return request<{ accepted: number }>(
    'segments',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    true,
  );
}

/** Cell totals for a map window, with at least two phones per cell. Returns no rows when the backend is off. */
export async function fetchRoadCells(bounds: {
  minLatIdx: number;
  maxLatIdx: number;
  minLonIdx: number;
  maxLonIdx: number;
}): Promise<RoadCell[]> {
  if (!backendConfigured) return [];
  const { data, error } = await getClient().rpc('road_segment_totals', {
    p_min_lat_idx: bounds.minLatIdx,
    p_max_lat_idx: bounds.maxLatIdx,
    p_min_lon_idx: bounds.minLonIdx,
    p_max_lon_idx: bounds.maxLonIdx,
  });
  if (error) throw new Error(`Could not load road smoothness: ${error.message}`);
  return (data ?? []).map((row: Record<string, unknown>) => ({
    latIdx: Number(row.lat_idx),
    lonIdx: Number(row.lon_idx),
    devices: Number(row.devices),
    distanceM: Number(row.distance_m),
    hazards: Number(row.hazards),
    hardHits: Number(row.hard_hits),
  }));
}

export async function fetchMyReports(): Promise<
  { id: string; reportId: string; category: HazardCategory; notes: string; createdAt: string }[]
> {
  await authHeaders(true);
  const { data, error } = await getClient()
    .from('reports')
    .select('id, report_code, category, notes, created_at')
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Could not load your reports: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: String(row.id),
    reportId: row.report_code,
    category: row.category as HazardCategory,
    notes: row.notes ?? '',
    createdAt: row.created_at,
  }));
}

export async function deleteMyData(): Promise<void> {
  await request('delete-me', { method: 'POST' }, true);
  const { error } = await getClient().auth.signOut({ scope: 'local' });
  if (error) throw new Error(`Your data was deleted, but sign-out failed: ${error.message}`);
}

export async function downloadCommunityExport(): Promise<void> {
  const data = await request<unknown>('export?format=geojson');
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/geo+json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'infralert-hazards.geojson';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export type ModeratorHazard = {
  id: number;
  category: HazardCategory;
  status: HazardStatus;
  severity: Severity | null;
  statusNote: string | null;
  statusChangedAt: string;
};

export type ModeratorZone = {
  id: number;
  reason: string;
  underReview: boolean;
  createdBy: string;
  createdAt: string;
};

export type ModeratorDevice = {
  id: string;
  blocked: boolean;
};

export type ModeratorQueue = {
  hazards: ModeratorHazard[];
  zones: ModeratorZone[];
  devices: ModeratorDevice[];
  truncated: {
    hazards: boolean;
    zones: boolean;
    devices: boolean;
  };
};

export type FeatureZoneReason = 'speed bump' | 'rail crossing' | 'manhole or drain' | 'other';

export async function fetchModeratorQueue(): Promise<ModeratorQueue> {
  const queue = await request<ModeratorQueue>('moderate', { method: 'GET' }, true);
  if (
    !queue ||
    !Array.isArray(queue.hazards) ||
    !Array.isArray(queue.zones) ||
    !Array.isArray(queue.devices) ||
    !queue.truncated ||
    typeof queue.truncated.hazards !== 'boolean' ||
    typeof queue.truncated.zones !== 'boolean' ||
    typeof queue.truncated.devices !== 'boolean'
  ) {
    throw new Error('Moderator queue response was invalid');
  }
  return queue;
}

export async function setModeratorDeviceBlocked(deviceId: string, blocked: boolean): Promise<void> {
  await request('moderate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: blocked ? 'block_device' : 'unblock_device', deviceId }),
  }, true);
}

export async function dismissModeratorHazard(
  hazardId: number,
  reason: FeatureZoneReason,
): Promise<void> {
  await request('moderate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'dismiss_hazard', hazardId, reason }),
  }, true);
}

export async function createModeratorZone(input: {
  lat: number;
  lon: number;
  reason: FeatureZoneReason;
}): Promise<void> {
  await request('moderate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'create_zone', ...input }),
  }, true);
}

export async function removeModeratorZone(zoneId: number): Promise<void> {
  await request('moderate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'remove_zone', zoneId }),
  }, true);
}
