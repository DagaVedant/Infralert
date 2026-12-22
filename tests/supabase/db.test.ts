// Database tests with several fake devices (issues #7, #8, #25, #26, #27, #28).
// Each test gets a fresh database with both migrations applied, and rescoring goes
// through packages/core/rescore.ts exactly as the edge functions do it.
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { PARAMS } from "../../packages/core/params.js";
import { rescoreHazards, type RpcCall } from "../../packages/core/rescore.js";
import { createDevice, createTestDb, pgliteRpc } from "./pglite.js";

const BASE = { lat: 40.5, lon: -74.45 };
const METRES_PER_DEG_LAT = 111_320;

// A pothole: a sharp dip then a rebound, with a small per-device wobble.
function potholeWindow(wobble = 0): number[] {
  return Array.from({ length: 64 }, (_, i) =>
    -1.5 * Math.exp(-((i - 28) ** 2) / 6) + 1.2 * Math.exp(-((i - 36) ** 2) / 6) + wobble * Math.sin(i));
}

interface EventOptions {
  northM?: number;
  kind?: "paired" | "camera" | "imu" | "manual";
  category?: string;
  shape?: "pothole" | "bump" | "spike" | null;
  modelClass?: "pothole" | "crack" | null;
  modelConf?: number | null;
  accuracyM?: number | null;
  severityScore?: number;
  lane?: string | null;
  heading?: number | null;
  hasPhoto?: boolean;
}

function event(options: EventOptions = {}) {
  const kind = options.kind ?? "paired";
  const imu = kind === "paired" || kind === "imu";
  return {
    clientId: randomUUID(),
    kind,
    category: options.category ?? "pothole",
    recordedAt: new Date(Date.now() - 60_000).toISOString(),
    lat: BASE.lat + (options.northM ?? 0) / METRES_PER_DEG_LAT,
    lon: BASE.lon,
    accuracyM: options.accuracyM === undefined ? 5 : options.accuracyM,
    projected: false,
    heading: options.heading === undefined ? 0 : options.heading,
    speedKmh: 30,
    peakG: imu ? 1.2 : null,
    troughG: imu ? -1.5 : null,
    p2pG: imu ? 2.7 : null,
    durationS: imu ? 0.12 : null,
    shape: imu ? (options.shape === undefined ? "pothole" : options.shape) : null,
    severityScore: imu ? options.severityScore ?? 50 : null,
    imuWindow: imu ? potholeWindow(0.02) : null,
    modelClass: options.modelClass === undefined ? (kind === "imu" ? null : "pothole") : options.modelClass,
    modelConf: options.modelConf === undefined ? (kind === "imu" ? null : 0.9) : options.modelConf,
    hasPhoto: options.hasPhoto ?? false,
    lane: options.lane ?? null
  };
}

let tripCounter = 0;
function trip(vehicleType: string | null = "sedan") {
  tripCounter += 1;
  return {
    id: `trip-${tripCounter}`,
    startedAt: new Date(Date.now() - 600_000).toISOString(),
    vehicle: "car",
    vehicleType,
    imuActive: true,
    cameraActive: true,
    mountShifts: 0,
    pausedS: 0
  };
}

let db: PGlite;
let rpc: RpcCall;

// Same order as the ingest edge function: store the batch in SQL, then rescore
// every touched hazard with packages/core.
async function upload(
  deviceId: string,
  events: ReturnType<typeof event>[],
  passes: unknown[] = [],
  tripValue = trip()
) {
  const result = await rpc("ingest_batch", {
    p_device_id: deviceId, p_trip: tripValue, p_events: events, p_passes: passes
  }) as IngestOutcome;
  const rescored = await rescoreHazards(rpc, result.touchedHazards, Date.now());
  result.newlyConfirmed = rescored.newlyConfirmed;
  return result;
}

interface IngestOutcome {
  touchedHazards: number[];
  results: { hazardId: number | null; outcome: string }[];
  [count: string]: unknown;
}

async function hazard(id: number) {
  const result = await db.query<Record<string, unknown>>("select * from public.hazards where id = $1", [id]);
  return result.rows[0];
}

async function hazardCount() {
  const result = await db.query<{ n: number }>("select count(*)::int as n from public.hazards");
  return result.rows[0].n;
}

function pass(hazardId: number, hit: boolean) {
  return { hazardId, passedAt: new Date().toISOString(), hit, imuActive: true, cameraActive: true };
}

// Three phones each hit the same pothole with camera and IMU: the usual way a
// hazard gets confirmed (the camera must agree on three devices, #179).
async function confirmedPothole(a: string, b: string) {
  const first = await upload(a, [event({ lane: "right" })]);
  const id = first.results[0].hazardId!;
  await upload(b, [event({ northM: 3, lane: "right" })]);
  await upload(await createDevice(db, randomUUID()), [event({ northM: 1 })]);
  expect((await hazard(id)).status).toBe("confirmed");
  return id;
}

let A: string, B: string, C: string, D: string;

describe("deployment security prerequisites (#5)", () => {
  it("keeps user data behind RLS and denies clients direct write access", async () => {
    const rlsTables = [
      "devices", "trips", "hazards", "events", "passes", "feature_zones", "votes",
      "hazard_merges", "reports", "rate_limit_events", "hazard_status_log",
      "road_segment_reports", "user_settings"
    ];
    const directWriteTables = rlsTables.filter((name) => name !== "user_settings");
    const protectedTables = await db.query<{ table_name: string }>(
      `select c.relname as table_name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = any($1::text[]) and c.relrowsecurity
       order by c.relname`,
      [rlsTables]
    );
    expect(protectedTables.rows.map((row) => row.table_name)).toEqual([...rlsTables].sort());

    const directWrites = await db.query<{ table_name: string; role_name: string; privilege: string }>(
      `select table_name, role_name, privilege
       from unnest($1::text[]) as tables(table_name)
       cross join unnest(array['anon', 'authenticated']::text[]) as roles(role_name)
       cross join unnest(array['INSERT', 'UPDATE', 'DELETE']::text[]) as privileges(privilege)
       where has_table_privilege(role_name, 'public.' || table_name, privilege)
          or exists (
            select 1 from pg_policies
            where schemaname = 'public' and tablename = table_name and cmd <> 'SELECT'
          )
       order by table_name, role_name, privilege`,
      [directWriteTables]
    );
    expect(directWrites.rows).toEqual([]);

    const settingsAccess = await db.query<{
      anon_select: boolean;
      authenticated_delete: boolean;
      owner_policies: number;
    }>(
      `select has_table_privilege('anon', 'public.user_settings', 'SELECT') as anon_select,
              has_table_privilege('authenticated', 'public.user_settings', 'DELETE') as authenticated_delete,
              (select count(*)::int from pg_policies
               where schemaname = 'public' and tablename = 'user_settings'
                 and coalesce(qual, '') || coalesce(with_check, '') like '%auth.uid%') as owner_policies`
    );
    expect(settingsAccess.rows[0]).toEqual({
      anon_select: false,
      authenticated_delete: false,
      owner_policies: 3
    });
  });
});

/** Five more phones, each driving past once with no hit. */
async function cleanPassesFromFiveDevices(hazardId: number) {
  for (let i = 0; i < 5; i++) {
    const device = await createDevice(db, randomUUID());
    await upload(device, [], [pass(hazardId, false)]);
  }
}

beforeEach(async () => {
  db = await createTestDb();
  rpc = pgliteRpc(db);
  A = await createDevice(db, randomUUID());
  B = await createDevice(db, randomUUID());
  C = await createDevice(db, randomUUID());
  D = await createDevice(db, randomUUID());
}, 60_000);

describe("ingest and clustering (#25)", () => {
  it("creates a candidate, joins later hits to it and confirms on the third device", async () => {
    const first = await upload(A, [event()]);
    expect(first.newCandidates).toBe(1);
    const id = first.results[0].hazardId!;
    expect((await hazard(id)).status).toBe("candidate");

    const second = await upload(B, [event({ northM: 4 })]);
    expect(second.results[0].hazardId).toBe(id);
    expect(second.newCandidates).toBe(0);
    expect(second.newlyConfirmed).toBe(0);

    const third = await upload(C, [event({ northM: 2 })]);
    expect(third.newlyConfirmed).toBe(1);
    const row = await hazard(id);
    expect(row.status).toBe("confirmed");
    expect(row.devices).toBe(3);
    expect(row.ai_verified).toBe(true);
    expect(row.confirmed_at).not.toBeNull();
  }, 30_000);

  it("never makes a hazard public without a camera detection", async () => {
    let id = 0;
    for (const device of [A, B, C, D]) {
      const result = await upload(device, [event({ kind: "imu" })]);
      id = result.results[0].hazardId!;
    }
    const row = await hazard(id);
    expect(row.devices).toBe(4);
    expect(row.status).toBe("candidate");
    const listed = await rpc("list_hazards", {}) as unknown[];
    expect(listed).toHaveLength(0);
  }, 30_000);

  it("shows a candidate only to the devices that found it", async () => {
    await upload(A, [event()]);
    expect(await rpc("list_hazards", { p_device_id: A })).toHaveLength(1);
    expect(await rpc("list_hazards", { p_device_id: B })).toHaveLength(0);
  }, 30_000);

  it("leaves candidates out of status=all for callers who did not report them (#183)", async () => {
    await upload(A, [event()]);
    expect(await rpc("list_hazards", { p_status: "all" })).toHaveLength(0);
    expect(await rpc("list_hazards", { p_status: "all", p_device_id: A })).toHaveLength(1);
  }, 30_000);

  it("keeps opposite directions apart", async () => {
    await upload(A, [event({ heading: 0 })]);
    await upload(B, [event({ heading: 180 })]);
    expect(await hazardCount()).toBe(2);
  }, 30_000);

  it("merges two nearby candidates once their centres drift within 15 m", async () => {
    const first = await upload(A, [event({ northM: 0, kind: "imu" })]);
    const second = await upload(B, [event({ northM: 20, kind: "imu" })]);
    expect(await hazardCount()).toBe(2);
    await upload(C, [event({ northM: 8, kind: "imu" })]);
    const last = await upload(D, [event({ northM: 8, kind: "imu" })]);
    expect(last.merged).toBe(1);
    expect(await hazardCount()).toBe(1);
    const kept = Math.min(first.results[0].hazardId!, second.results[0].hazardId!);
    expect((await hazard(kept)).hits).toBe(4);
    const merges = await db.query("select kept, gone from public.hazard_merges");
    expect(merges.rows).toHaveLength(1);
  }, 30_000);

  it("returns the same answer when a batch is retried", async () => {
    const batch = [event()];
    const first = await upload(A, batch);
    const retry = await upload(A, batch, [], { ...trip(), id: "trip-retry" });
    expect(retry.duplicates).toBe(1);
    expect(retry.results[0].hazardId).toBe(first.results[0].hazardId);
  }, 30_000);

  it("marks low GPS accuracy only when it is worse than 25 m", async () => {
    await upload(A, [event({ accuracyM: 5 }), event({ accuracyM: 40, northM: 2 }), event({ accuracyM: null, northM: 4 })]);
    const rows = await db.query<{ accuracy_m: number | null; low_accuracy: boolean }>(
      "select accuracy_m, low_accuracy from public.events order by id");
    expect(rows.rows.map((row) => row.low_accuracy)).toEqual([false, true, true]);
  }, 30_000);
});

describe("shapes, feature zones and fixed potholes (#26)", () => {
  it("logs speed bumps without making a hazard", async () => {
    const result = await upload(A, [event({ shape: "bump" })]);
    expect(result.results[0]).toMatchObject({ outcome: "bump_logged", hazardId: null });
    expect(await hazardCount()).toBe(0);
  }, 30_000);

  it("never attaches hits inside a feature zone", async () => {
    await db.query(
      "insert into public.feature_zones (geom, reason, created_by) values (extensions.st_setsrid(extensions.st_makepoint($1::float8, $2::float8), 4326)::extensions.geography, 'speed bump', 'moderator')",
      [BASE.lon, BASE.lat]);
    const result = await upload(A, [event({ northM: 5 })]);
    expect(result.results[0]).toMatchObject({ outcome: "feature_zone", hazardId: null });
    expect(await hazardCount()).toBe(0);
  }, 30_000);

  it("turns 3 bump trips at one spot into an automatic zone", async () => {
    for (const device of [A, B, C]) await upload(device, [event({ shape: "bump", kind: "imu" })]);
    const result = await rpc("housekeeping", {}) as { newFeatureZones: number };
    expect(result.newFeatureZones).toBe(1);
  }, 30_000);

  it("makes no automatic zone where the camera saw a pothole", async () => {
    for (const device of [A, B, C]) await upload(device, [event({ shape: "bump", kind: "paired" })]);
    const result = await rpc("housekeeping", {}) as { newFeatureZones: number };
    expect(result.newFeatureZones).toBe(0);
  }, 30_000);

  it("stores a severity class using each reporter's vehicle force factor", async () => {
    // Spec 30.2: common severity = measured x force factor. Truck 1.2 x 1.3 = 1.56,
    // sedan 1.2 x 1.0 = 1.2. Mean 1.38 is medium (0.8 to 1.5).
    const first = await upload(A, [event({ severityScore: 1.2 })], [], trip("truck"));
    const id = first.results[0].hazardId!;
    expect((await hazard(id))).toMatchObject({ severity: "high" });
    await upload(B, [event({ severityScore: 1.2, northM: 2 })], [], trip("sedan"));
    const row = await hazard(id);
    expect(row.severity_score).toBeCloseTo(1.38, 5);
    expect(row.severity).toBe("medium");
    const trips = await db.query<{ vehicle_type: string }>(
      "select vehicle_type from public.trips order by vehicle_type");
    expect(trips.rows.map((row) => row.vehicle_type)).toEqual(["sedan", "truck"]);
  }, 30_000);

  it("stores a lane only when 2 devices agree and they are a majority", async () => {
    const first = await upload(A, [event({ lane: "right" })]);
    const id = first.results[0].hazardId!;
    expect((await hazard(id)).lane).toBeNull();
    await upload(B, [event({ lane: "right", northM: 2 })]);
    expect((await hazard(id))).toMatchObject({ lane: "right", lane_devices: 2 });
    await upload(C, [event({ lane: "left", northM: 1 })]);
    await upload(D, [event({ lane: "left", northM: 1 })]);
    expect((await hazard(id)).lane).toBeNull();
    const detail = await rpc("hazard_details", { p_hazard_id: id }) as { lane: string | null };
    expect(detail.lane).toBeNull();
  }, 30_000);

  it("marks a confirmed hazard possibly fixed after 5 clean passes from 5 devices, not 4", async () => {
    const id = await confirmedPothole(A, B);
    const others = [C, D, await createDevice(db, randomUUID()), await createDevice(db, randomUUID())];
    for (const device of others) await upload(device, [], [pass(id, false)]);
    expect((await hazard(id)).status).toBe("confirmed");
    await upload(await createDevice(db, randomUUID()), [], [pass(id, false)]);
    const row = await hazard(id);
    expect(row.status).toBe("possibly_fixed");
    expect(row.status_note).toBe("clean_passes");
    expect(await rpc("list_hazards", {})).toHaveLength(1);
  }, 60_000);

  it("one phone passing 5 times does not mark a hazard fixed", async () => {
    const id = await confirmedPothole(A, B);
    for (let i = 0; i < 5; i++) await upload(C, [], [pass(id, false)]);
    expect((await hazard(id)).status).toBe("confirmed");
  }, 60_000);

  it("a later pass that feels the hazard reopens it", async () => {
    const id = await confirmedPothole(A, B);
    await cleanPassesFromFiveDevices(id);
    expect((await hazard(id)).status).toBe("possibly_fixed");
    await upload(C, [], [pass(id, true)]);
    expect((await hazard(id)).status).toBe("confirmed");
  }, 60_000);

  it("stores no passes from a blocked device", async () => {
    const id = await confirmedPothole(A, B);
    await db.query("update public.devices set blocked = true where id = $1", [C]);
    const result = await upload(C, [], [pass(id, false)]);
    expect(result.passes).toBe(0);
    const passes = await db.query("select 1 from public.passes where device_id = $1", [C]);
    expect(passes.rows).toHaveLength(0);
  }, 30_000);

  it("reopens a possibly fixed hazard on a new qualifying hit and clears its passes", async () => {
    const id = await confirmedPothole(A, B);
    await cleanPassesFromFiveDevices(id);
    expect((await hazard(id)).status).toBe("possibly_fixed");
    await upload(D, [event({ northM: 1 })]);
    expect((await hazard(id)).status).toBe("confirmed");
    const passes = await db.query("select * from public.passes where hazard_id = $1", [id]);
    expect(passes.rows).toHaveLength(0);
  }, 60_000);

  it("moves a pass for a merged hazard and skips one for a deleted hazard", async () => {
    const first = await upload(A, [event({ northM: 0, kind: "imu" })]);
    const second = await upload(B, [event({ northM: 20, kind: "imu" })]);
    await upload(C, [event({ northM: 8, kind: "imu" })]);
    await upload(D, [event({ northM: 8, kind: "imu" })]);
    const gone = Math.max(first.results[0].hazardId!, second.results[0].hazardId!);
    const kept = Math.min(first.results[0].hazardId!, second.results[0].hazardId!);
    const result = await upload(C, [], [pass(gone, false), pass(999_999, false)]);
    expect(result).toMatchObject({ passes: 1, passesSkipped: 1 });
    const passes = await db.query<{ hazard_id: number }>("select hazard_id from public.passes");
    expect(passes.rows.map((row) => Number(row.hazard_id))).toEqual([kept]);
  }, 60_000);
});

describe("votes and duplicate reports (#27)", () => {
  async function vote(device: string, hazardId: number, kind: string) {
    return rpc("apply_vote", {
      p_device_id: device, p_hazard_id: hazardId, p_vote: kind, p_reason: null,
      p_fixed_votes_to_archive: PARAMS.fixedVotesToArchive,
      p_not_pothole_votes_to_dismiss: PARAMS.notPotholeVotesToDismiss
    });
  }

  it("Still there reconfirms a possibly fixed hazard, and 3 Fixed votes archive it", async () => {
    const id = await confirmedPothole(A, B);
    await cleanPassesFromFiveDevices(id);
    await vote(D, id, "still_there");
    expect((await hazard(id)).status).toBe("confirmed");
    await cleanPassesFromFiveDevices(id);
    expect((await hazard(id)).status).toBe("possibly_fixed");
    await vote(A, id, "fixed");
    await vote(B, id, "fixed");
    expect((await hazard(id)).status).toBe("possibly_fixed");
    await vote(C, id, "fixed");
    const row = await hazard(id);
    expect(row).toMatchObject({ status: "archived", status_note: "fixed_vote" });
  }, 90_000);

  it("ignores Fixed and Not a pothole votes from accounts under 24 hours old", async () => {
    const id = await confirmedPothole(A, B);
    for (let i = 0; i < 3; i++) {
      const young = await createDevice(db, randomUUID(), 0);
      await vote(young, id, "not_pothole");
    }
    expect((await hazard(id)).status).toBe("confirmed");
    expect((await db.query("select 1 from public.feature_zones")).rows).toHaveLength(0);
  }, 30_000);

  it("allows one vote per device per hazard per 24 hours", async () => {
    const id = await confirmedPothole(A, B);
    await vote(C, id, "still_there");
    await expect(vote(C, id, "fixed")).rejects.toThrow(/already voted/);
    await db.query("update public.votes set created_at = now() - interval '25 hours'");
    await expect(vote(C, id, "still_there")).resolves.toBeTruthy();
  }, 30_000);

  it("3 Not a pothole votes dismiss the hazard and create a zone", async () => {
    const id = await confirmedPothole(A, B);
    for (const device of [B, C, D]) {
      await rpc("apply_vote", {
        p_device_id: device, p_hazard_id: id, p_vote: "not_pothole", p_reason: "speed bump",
        p_fixed_votes_to_archive: 3, p_not_pothole_votes_to_dismiss: 3
      });
    }
    expect((await hazard(id)).status).toBe("dismissed");
    const zones = await db.query<{ reason: string }>("select reason from public.feature_zones");
    expect(zones.rows).toEqual([{ reason: "speed bump" }]);
  }, 30_000);

  async function report(device: string, extra: Record<string, unknown> = {}) {
    return await rpc("submit_manual_report", {
      p_device_id: device, p_client_id: randomUUID(), p_category: "pothole",
      p_lat: BASE.lat, p_lon: BASE.lon, p_approx_location: false, p_notes: null, p_has_photo: false,
      p_same_as_hazard_id: null, p_recurrence_of: null,
      p_radius_m: PARAMS.manualCommunityRadiusM, p_window_seconds: PARAMS.manualCommunityWindowMs / 1000,
      p_min_devices: PARAMS.manualOtherConfirmDevices, ...extra
    }) as { reportId: string; hazardId: number; duplicateOf: number | null };
  }

  it("lists nearby hazards before a manual report so the app can warn", async () => {
    const id = await confirmedPothole(A, B);
    const nearby = await rpc("nearby_hazards", {
      p_lat: BASE.lat + 10 / METRES_PER_DEG_LAT, p_lon: BASE.lon, p_category: "pothole",
      p_radius_m: PARAMS.manualCommunityRadiusM, p_device_id: C
    }) as { id: number }[];
    expect(nearby.map((item) => item.id)).toEqual([id]);
  }, 30_000);

  it("Same hazard adds to it, New or worse starts a linked one", async () => {
    const id = await confirmedPothole(A, B);
    const same = await report(C, { p_same_as_hazard_id: id });
    expect(same.reportId).toMatch(/^IA-[0-9A-F]{8}$/);
    expect(same).toMatchObject({ hazardId: id, duplicateOf: id });
    const worse = await report(D, { p_recurrence_of: id });
    expect(worse.hazardId).not.toBe(id);
    const linked = await db.query<{ recurrence_of: number }>(
      "select recurrence_of from public.reports where hazard_id = $1", [worse.hazardId]);
    expect(Number(linked.rows[0].recurrence_of)).toBe(id);
  }, 30_000);

  it("makes debris public once 2 devices report it", async () => {
    const debris = { p_category: "debris" };
    const first = await report(A, debris);
    expect((await hazard(first.hazardId)).status).toBe("candidate");
    const second = await report(B, debris);
    expect(second.hazardId).toBe(first.hazardId);
    expect((await hazard(first.hazardId))).toMatchObject({ status: "confirmed", ai_verified: false });
  }, 30_000);

  it("does not make debris public from 2 accounts under 24 hours old", async () => {
    const debris = { p_category: "debris" };
    const first = await report(await createDevice(db, randomUUID(), 0), debris);
    await report(await createDevice(db, randomUUID(), 0), debris);
    expect((await hazard(first.hazardId)).status).toBe("candidate");
  }, 30_000);
});

describe("moderators and abuse limits (#28)", () => {
  it("refuses moderator actions from a normal device", async () => {
    const id = await confirmedPothole(A, B);
    await expect(rpc("moderator_hide_hazard", { p_moderator_id: C, p_hazard_id: id }))
      .rejects.toThrow(/moderator access required/);
    expect((await hazard(id)).status).toBe("confirmed");
  }, 30_000);

  it("lets a moderator hide, reopen and merge hazards", async () => {
    await db.query("update public.devices set is_moderator = true where id = $1", [D]);
    const id = await confirmedPothole(A, B);
    await rpc("moderator_hide_hazard", { p_moderator_id: D, p_hazard_id: id });
    expect((await hazard(id)).status).toBe("dismissed");
    expect(await rpc("list_hazards", {})).toHaveLength(0);

    await rpc("moderator_reopen_hazard", { p_moderator_id: D, p_hazard_id: id });
    expect((await hazard(id)).status).toBe("candidate");
    await rescoreHazards(rpc, [id], Date.now());
    expect((await hazard(id)).status).toBe("confirmed");

    const far = await upload(C, [event({ northM: 40 })]);
    const farId = far.results[0].hazardId!;
    await rpc("moderator_merge_hazards", { p_moderator_id: D, p_kept: id, p_gone: farId });
    expect(await hazard(farId)).toBeUndefined();
    expect((await hazard(id)).hits).toBe(4);
  }, 60_000);

  it("demotes a confirmed hazard when a device is blocked", async () => {
    const id = await confirmedPothole(A, B);
    await db.query("update public.devices set blocked = true where id = $1", [B]);
    await rescoreHazards(rpc, [id], Date.now(), { allowDemotion: true });
    expect((await hazard(id))).toMatchObject({ status: "candidate", status_note: "evidence_removed" });
  }, 30_000);

  it("stops a device at its rate limit", async () => {
    const allow = () => rpc("consume_rate_limit", {
      p_device_id: A, p_action: "votes", p_limit: 3, p_window_seconds: 86_400, p_amount: 1
    });
    expect([await allow(), await allow(), await allow(), await allow()]).toEqual([true, true, true, false]);
  }, 30_000);

  it("uses no upload allowance when the upload is refused or fails", async () => {
    const send = (tripValue: object, passLimit: number) => rpc("ingest_batch_limited", {
      p_device_id: A, p_trip: tripValue, p_events: [event()], p_passes: [pass(999_999, false)],
      p_events_limit: 5, p_passes_limit: passLimit, p_window_seconds: 3600
    });
    const used = async () => (await db.query<{ n: number }>(
      "select count(*)::int as n from public.rate_limit_events where device_id = $1", [A])).rows[0].n;
    await rpc("consume_rate_limit", {
      p_device_id: A, p_action: "passes", p_limit: 1, p_window_seconds: 3600, p_amount: 1
    });
    expect(await send(trip(), 1)).toBeNull();
    expect(await used()).toBe(1);
    await expect(send({}, 5)).rejects.toThrow();
    expect(await used()).toBe(1);
    expect(await send(trip(), 5)).not.toBeNull();
    expect(await used()).toBe(3);
  }, 30_000);
});

describe("road totals (#180, #181)", () => {
  const cell = { latIdx: 4050, lonIdx: -7445 };
  const submit = (device: string, distanceM: number, hazards: number) => rpc("submit_road_segments", {
    p_device_id: device, p_trip_id: "t1", p_cells: [{ ...cell, distanceM, hazards, hardHits: 0 }]
  });
  const totals = async () => (await db.query<Record<string, unknown>>(
    "select * from public.road_segment_totals(4050, 4050, -7445, -7445)")).rows;

  it("accepts every rate limit action the functions use", async () => {
    for (const action of ["events", "passes", "reports", "votes", "segments"]) {
      expect(await rpc("consume_rate_limit", {
        p_device_id: A, p_action: action, p_limit: 1, p_window_seconds: 60, p_amount: 1
      }), action).toBe(true);
    }
  }, 30_000);

  it("hides a cell until 5 phones drove it and rounds what it shows", async () => {
    await submit(A, 1234, 7);
    for (const id of [B, C, D]) await submit(id, 100, 0);
    await submit(await createDevice(db, randomUUID()), 1, 0);
    await submit(await createDevice(db, randomUUID(), 0), 500, 0);
    expect(await totals()).toEqual([]);
    await submit(await createDevice(db, randomUUID()), 100, 0);
    const [row] = await totals();
    expect([row.devices, Number(row.distance_m), Number(row.hazards)]).toEqual([5, 1500, 5]);
  }, 30_000);
});

describe("my data and settings (#7, #9)", () => {
  it("exports all of one device's data and nothing from others", async () => {
    await confirmedPothole(A, B);
    await db.query("insert into public.user_settings (user_id, vehicle_type) values ($1, 'suv')", [A]);
    const exported = await rpc("device_data_export", { p_device_id: A }) as Record<string, unknown[]> & {
      settings: { vehicleType: string };
    };
    expect(exported.events).toHaveLength(1);
    expect(exported.trips).toHaveLength(1);
    expect(exported.settings.vehicleType).toBe("suv");
    expect(JSON.stringify(exported)).not.toContain(B);
  }, 30_000);

  it("delete my data removes everything and drops the hazard back to candidate", async () => {
    const id = await confirmedPothole(A, B);
    await db.query("insert into public.user_settings (user_id) values ($1)", [A]);
    const deleted = await rpc("delete_device_data", { p_device_id: A }) as { events: number; hazardIds: number[] };
    expect(deleted.events).toBe(1);
    await rescoreHazards(rpc, deleted.hazardIds, Date.now(), { allowDemotion: true });
    expect((await hazard(id)).status).toBe("candidate");
    for (const table of ["events", "trips", "user_settings"]) {
      const column = table === "user_settings" ? "user_id" : "device_id";
      const rows = await db.query(`select 1 from public.${table} where ${column} = $1`, [A]);
      expect(rows.rows).toHaveLength(0);
    }
    // Deleting the last device's data removes the hazard entirely.
    const others = await db.query<{ device_id: string }>(
      "select distinct device_id from public.events where device_id <> $1", [B]);
    for (const { device_id } of others.rows) await rpc("delete_device_data", { p_device_id: device_id });
    const last = await rpc("delete_device_data", { p_device_id: B }) as { hazardIds: number[] };
    expect(last.hazardIds).toEqual([]);
    expect(await hazard(id)).toBeUndefined();
  }, 30_000);

  it("lets each signed-in person read and write only their own settings", async () => {
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A]);
    await db.query("insert into public.user_settings (user_id, vehicle_type) values ($1, 'truck')", [A]);
    await expect(db.query("insert into public.user_settings (user_id) values ($1)", [B])).rejects.toThrow();
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [B]);
    const visible = await db.query("select * from public.user_settings");
    expect(visible.rows).toHaveLength(0);
    await db.exec("reset role");
  }, 30_000);
});
