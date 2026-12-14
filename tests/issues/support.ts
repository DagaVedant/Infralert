// Shared helpers for the issue tests. They run against a local Supabase (`supabase start`)
// and empty the database, so they refuse to talk to any other host.
import { execSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { STAGE } from "./stage.ts";

const status = Object.fromEntries(
  [...execSync(`supabase status -o env --workdir "${STAGE}"`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    .matchAll(/^(\w+)="?([^"\r\n]*)"?/gm)].map((m) => [m[1], m[2]])
);
export const API = status.API_URL;
export const ANON = status.ANON_KEY;
const SERVICE = status.SERVICE_ROLE_KEY;
const SECRET = status.JWT_SECRET;
const DB_URL = status.DB_URL;
if (!API || !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) {
  throw new Error("local Supabase is not running (run `supabase start`)");
}

export const ROOT = new URL("../../", import.meta.url);
export const readRepo = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const serviceHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" };

async function ok(response: Response): Promise<any> {
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.url} ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

export const select = (path: string): Promise<any[]> =>
  fetch(`${API}/rest/v1/${path}`, { headers: serviceHeaders }).then(ok);
export const insert = (table: string, rows: object): Promise<any[]> =>
  fetch(`${API}/rest/v1/${table}`, {
    method: "POST", headers: { ...serviceHeaders, Prefer: "return=representation" }, body: JSON.stringify(rows)
  }).then(ok);
export const update = (path: string, patch: object): Promise<any[]> =>
  fetch(`${API}/rest/v1/${path}`, {
    method: "PATCH", headers: { ...serviceHeaders, Prefer: "return=representation" }, body: JSON.stringify(patch)
  }).then(ok);
export const rpc = (name: string, args: object): Promise<any> =>
  fetch(`${API}/rest/v1/rpc/${name}`, { method: "POST", headers: serviceHeaders, body: JSON.stringify(args) }).then(ok);

export function sql(statement: string): void {
  // psql lives inside the database container, so nothing extra has to be installed
  execSync("docker exec -i supabase_db_infralert psql -U postgres -v ON_ERROR_STOP=1 -q", { input: statement });
}

export function resetData(): void {
  sql("truncate public.hazards, public.devices, public.feature_zones, public.hazard_merges cascade; delete from auth.users;");
}

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** A brand new anonymous-style device. Created through the admin API to avoid the sign-up rate limit. */
export async function newDevice(options: { ageDays?: number; blocked?: boolean } = {}) {
  const user = await fetch(`${API}/auth/v1/admin/users`, {
    method: "POST", headers: serviceHeaders,
    body: JSON.stringify({ email: `${randomUUID()}@test.invalid`, email_confirm: true })
  }).then(ok);
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
    sub: user.id, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600
  })}`;
  const token = `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
  await insert("devices", {
    id: user.id,
    blocked: options.blocked ?? false,
    created_at: new Date(Date.now() - (options.ageDays ?? 60) * 86_400_000).toISOString()
  });
  return { id: user.id as string, token };
}
export type Device = Awaited<ReturnType<typeof newDevice>>;

export function call(path: string, device?: Device, body?: unknown, headers: Record<string, string> = {}) {
  return fetch(`${API}/functions/v1/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      apikey: ANON,
      ...(device ? { Authorization: `Bearer ${device.token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

export const SPOT = { lat: 37.3382, lon: -121.8863 };

export async function addHazard(fields: Record<string, unknown> = {}, spot = SPOT): Promise<number> {
  const now = new Date().toISOString();
  const [row] = await insert("hazards", {
    category: "pothole", status: "confirmed", geom: `SRID=4326;POINT(${spot.lon} ${spot.lat})`,
    first_seen: now, last_seen: now, confirmed_at: now, ...fields
  });
  return row.id;
}

export const statusOf = async (hazardId: number): Promise<string> =>
  (await select(`hazards?id=eq.${hazardId}&select=status`))[0]?.status;

/** A valid ingest body: one paired pothole event far from `SPOT`, plus the given passes. */
export function ingestBody(options: {
  passes?: { hazardId: number; passedAt?: string; hit?: boolean }[];
  at?: { lat: number; lon: number };
} = {}) {
  const at = options.at ?? SPOT;
  const window = Array.from({ length: 64 }, (_, i) => (i === 30 ? -1.2 : i === 34 ? 0.9 : 0));
  return {
    trip: {
      id: randomUUID(), startedAt: new Date(Date.now() - 600_000).toISOString(), vehicle: "car",
      imuActive: true, cameraActive: true, mountShifts: 0, pausedS: 0
    },
    events: [{
      clientId: randomUUID(), kind: "paired", category: "pothole", recordedAt: Date.now() - 60_000,
      lat: at.lat, lon: at.lon, accuracyM: 5, projected: false, heading: 90, speedKmh: 30,
      peakG: 1.2, troughG: -1.4, p2pG: 2.6, durationS: 0.3, gyroPeakDps: 40, shape: "pothole",
      severityScore: 60, imuWindow: window, modelClass: "pothole", modelConf: 0.9, hasPhoto: false
    }],
    passes: (options.passes ?? []).map((pass) => ({
      hazardId: pass.hazardId, passedAt: pass.passedAt ?? new Date().toISOString(),
      hit: pass.hit ?? false, imuActive: true, cameraActive: true
    }))
  };
}

export function sqlValue(statement: string): string {
  return execSync("docker exec -i supabase_db_infralert psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qtA", {
    input: statement, encoding: "utf8"
  }).trim();
}

/** Every migration file, so a fix may edit the first one or add another. */
export const migrations = (): string[] => {
  const dir = new URL("supabase/migrations/", ROOT);
  return readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(new URL(f, dir), "utf8"));
};

export async function uploadPhoto(path: string): Promise<void> {
  await fetch(`${API}/storage/v1/object/photos/${path}`, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "image/jpeg" },
    body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
  }).then(ok);
}
