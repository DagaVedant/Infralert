// Bugs that are still open on the server side. Each test checks the correct behaviour, so it fails
// today, and `it.fails` keeps `npm test` green. When a bug is fixed its test goes red: change `bug(`
// to `it(`. To see the real failures: SHOW_BUGS=1 npx vitest run supabase/tests/knownBugs.test.ts
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { PARAMS } from "../../packages/core/params.js";
import type { RpcCall } from "../../packages/core/rescore.js";
import { validateIngestRequest } from "../../packages/core/validate.js";
import { allRows } from "../functions/_shared/pages.js";
import { createTestDb, pgliteRpc } from "./pglite.js";

const bug = process.env.SHOW_BUGS ? it : it.fails;

type Handler = (request: Request) => Promise<Response>;
const http = vi.hoisted(() => ({ handler: null as unknown, rpc: null as unknown }));

// http.ts needs Deno, so only the parts the hazards function uses are replaced.
vi.mock("../functions/_shared/http.ts", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  return {
    serve: (handler: unknown) => { http.handler = handler; },
    createServiceClient: () => ({
      rpc: async (name: string, args: Record<string, unknown>) => {
        try {
          return { data: await (http.rpc as RpcCall)(name, args), error: null };
        } catch (error) {
          return { data: null, error };
        }
      }
    }),
    authenticate: async () => { throw new Error("not used"); },
    isResponse: (value: unknown) => value instanceof Response,
    jsonResponse: json,
    errorResponse: (message: string, status: number) => json({ error: message }, status),
    failureResponse: () => json({ error: "Internal error" }, 500),
    methodNotAllowed: () => json({}, 405)
  };
});

let db: PGlite;
const get = (query = "") => (http.handler as Handler)(new Request(`http://localhost/hazards${query}`));

async function addHazard(columns: { status: string; lastSeenDaysAgo: number; lane?: string }): Promise<number> {
  const result = await db.query<{ id: number }>(
    `insert into public.hazards (category, status, geom, last_seen, first_seen, status_changed_at, lane)
     values ('pothole', $1, extensions.st_setsrid(extensions.st_makepoint(-74.45, 40.5), 4326)::extensions.geography,
       now() - make_interval(days => $2::int), now() - interval '40 days', now(), $3) returning id`,
    [columns.status, columns.lastSeenDaysAgo, columns.lane ?? null]);
  return Number(result.rows[0].id);
}

// one database for the whole file: building it is the slow part
beforeAll(async () => {
  db = await createTestDb();
  http.rpc = pgliteRpc(db);
  // a variable path keeps this Deno file out of the Node type check
  const hazardsFunction = "../functions/hazards/index.ts";
  await import(hazardsFunction);
}, 120_000);

describe("hazard list", () => {
  it("lists a confirmed hazard, and refuses a badly written date", async () => {
    const id = await addHazard({ status: "confirmed", lastSeenDaysAgo: 1, lane: "right" });
    const rows = await (await get()).json() as { id: number }[];
    expect(rows.map((row) => Number(row.id))).toContain(id);
    expect((await get("?since=yesterday")).status).toBe(400);
  });

  it("B3: sends each hazard's lane", async () => {
    const id = await addHazard({ status: "confirmed", lastSeenDaysAgo: 1, lane: "right" });
    const listed = await (http.rpc as RpcCall)("list_hazards", {}) as { id: number; lane: string }[];
    if (listed.find((row) => Number(row.id) === id)?.lane !== "right") throw new Error("setup: no lane in the database");
    const rows = await (await get()).json() as { id: number; lane?: string }[];
    expect(rows.find((row) => Number(row.id) === id)?.lane).toBe("right");
  });

  it("B16: a date that does not exist is the caller's mistake (400), not a server error (500)", async () => {
    expect((await get("?since=2026-13-45")).status).toBe(400);
    expect((await get("?since=2026-02-30")).status).toBe(400);
    expect((await get("?since=2028-02-29")).status).toBe(200);
  });
});

describe("housekeeping", () => {
  // Decided in issue #126 (spec 11.6): the 14 days count from the last hit, not from the status change.
  it("B14: a possibly fixed hazard with no hit for 14 days is archived at the next run", async () => {
    const id = await addHazard({ status: "possibly_fixed", lastSeenDaysAgo: 20 });
    await (http.rpc as RpcCall)("housekeeping", {});
    const row = await db.query<{ status: string }>("select status from public.hazards where id = $1", [id]);
    expect(row.rows[0].status).toBe("archived");
  });
});

describe("blocking a device", () => {
  it("B15: reads every event of a busy device, not only the first page", async () => {
    const events = Array.from({ length: 2300 }, (_, i) => i);
    // like the API: never more than 1000 rows, whatever is asked for
    const page = vi.fn(async (from: number, to: number) => events.slice(from, Math.min(to + 1, from + 1000)));
    expect(await allRows(page)).toEqual(events);
    expect(page).toHaveBeenCalledTimes(3);
  });
});

describe("limits", () => {
  // a 301 to 500 event trip passes validation and then always gets "too many requests"
  it("B13: the largest allowed trip fits inside the hourly limit", () => {
    expect(PARAMS.eventBatchMax).toBeLessThanOrEqual(PARAMS.limits.eventsPerHour);
  });

  // the phone needs this to say "I drove past and felt nothing", which is how a hazard gets fixed
  it("B1: accepts a trip with clean passes and no events", () => {
    const result = validateIngestRequest({
      trip: {
        id: "trip-1", startedAt: new Date().toISOString(), vehicle: "car", vehicleType: "sedan",
        imuActive: true, cameraActive: true, mountShifts: 0, pausedS: 0
      },
      events: [],
      passes: [{ hazardId: 1, passedAt: new Date().toISOString(), hit: false, imuActive: true, cameraActive: true }]
    });
    expect(result).not.toHaveProperty("error");
  });
});

