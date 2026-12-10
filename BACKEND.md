# Infralert -- Backend Spec Sheet

You own the backend. Your teammate owns the frontend (the PWA) and model
training. `spec.md` is the full product spec and wins if anything here
disagrees with it. This sheet is your slice of `spec.md`, plus the team rules
and the contract between your work and the frontend.

Read first: `spec.md` sections 10, 11, 15, 16, 19, 20, 21 and 29.

---

## 1. Team rules (read before your first commit)

### 1.1 Commits and pull requests

- **No co-author or attribution lines.** No `Co-Authored-By:` trailers, no
  "Generated with ..." lines, no AI-tool footers, no "Signed-off-by" unless
  the team agrees on it later. This applies to commit messages, PR titles, PR
  bodies, and merge commits. If an AI tool or editor adds these by default,
  turn that off or delete them before you commit.
- **Commit as yourself.** Your own git `user.name` and `user.email`, not a bot
  or a shared account.
- **Small, meaningful commits.** One logical change each, about 3-5 per
  feature (for example: schema, then function, then tests, then fix). No
  "wip", "stuff" or "fix" messages and no giant end-of-week commits.
- **Message format:** short imperative subject, 72 characters max, then an
  optional body explaining why.
  `Add twin merge to ingest`, not `added merging and some other things`.
- **Branches:** never commit straight to `main`. Use `backend/<topic>` (e.g.
  `backend/ingest-clustering`). Open a PR into `main`; the other person
  reviews it before it merges. Squash or rebase merge, whichever keeps history
  readable, but keep the no-attribution rule in the final message.
- **Never commit secrets.** No `.env`, service-role keys, database URLs or
  Supabase access tokens. Put examples in `.env.example` with fake values.
  If a secret is ever pushed, rotate it immediately and tell your teammate.

### 1.2 Code

- **Smallest thing that works.** Don't build what nobody asked for. Reuse
  what is in the repo first, then the platform (Postgres, PostGIS, Supabase
  features), then an already-installed dependency. Don't add a dependency for
  a few lines.
- **Root-cause fixes.** Fix a bug where it starts, and check every caller.
- **Mark deliberate shortcuts** in a comment: `shortcut: <limit>, <when to
  upgrade>`. Example: `shortcut: per-device rate limit counts rows, switch to
  a counter table if ingest gets slow`.
- **Never cut corners on:** input validation at the API boundary, anything
  that could lose user data, security (RLS, keys, storage access), privacy
  rules from `spec.md` section 16, or anything listed in this sheet.
- **Tests:** every non-trivial rule gets at least one test (the worked score
  examples, clustering, merge, validation, RLS).
- **Plain ASCII** in code, comments, commits, PRs and docs: `-` or `--` for
  dashes, straight quotes, `...` for ellipses.
- **TypeScript strict mode** in `packages/core` and the Edge Functions.
- **One source of truth for numbers.** Every threshold lives in
  `packages/core/params.ts`. No magic numbers in SQL or functions; pass them
  in from `params.ts`.

### 1.3 Working together

- **Shared files need a heads-up.** `packages/core/params.ts` and the API
  types in `packages/core/api.ts` are shared. Change them only in their own
  small PR, and tell your teammate in the PR description what changed.
- **Contract first.** If you need to change a request or response shape in
  section 4, change `api.ts` and this sheet in the same PR, before changing
  the function.
- **Staging, not production, for experiments.** The simulator, load tests and
  any destructive script run against the staging Supabase project only.
- **Say when you're blocked.** If something in `spec.md` is unclear or wrong,
  raise it rather than guessing; fix the spec in a PR once agreed.

---

## 2. What you own

| Area | Files | Spec section |
|---|---|---|
| Supabase projects (staging + production), auth, storage | `supabase/config.toml` | 19 |
| Database schema, PostGIS, indexes, RLS | `supabase/migrations/` | 19 |
| Edge Functions | `supabase/functions/*` | 20 |
| Clustering, twin merge, recompute | `packages/core/cluster.ts` | 11.1-11.3 |
| Weighted score, gates, status machine | `packages/core/score.ts` | 11.5-11.6 |
| Upload validation | `packages/core/validate.ts` | 20.1 |
| DTW matching | `packages/core/dtw.ts` | 10 |
| Passes and possibly fixed | `ingest`, `housekeeping` | 11.7 |
| Feature zones | `ingest`, `housekeeping`, `vote`, `moderate` | 11.4 |
| Export | `supabase/functions/export` | 21 |
| Delete my data | `supabase/functions/delete-me` | 16.5 |
| Rate limits and abuse controls | `ingest`, `report`, `vote` | 20.2 |
| CLI simulator and staging seed | `tools/simulate/` | 15.2 |
| Golden port test harness | `tools/golden/` | 18.2 |
| API and RLS tests | `supabase/tests/` | 18.3 |

**Not yours** (the frontend owns these; don't change them without asking):
the `app/` folder, `model/`, `packages/core/detector.ts`, `gravity.ts`,
`ahead.ts` and `geo.ts`, `tools/replay/`, and the in-browser simulator UI.
You can read and import them. `geo.ts` has the distance and heading helpers
you should reuse instead of writing your own.

---

## 3. Stack

- Supabase: Postgres 15+ with PostGIS, anonymous sign-in on, Storage, Edge
  Functions (Deno, TypeScript), cron (`pg_cron` or Supabase scheduled
  functions).
- Local development: Supabase CLI (`supabase start`), migrations in SQL.
- Tests: Vitest for `packages/core`; Deno test or Vitest against a local
  Supabase for the functions; SQL tests for RLS (pgTAP or plain queries run
  as different roles).
- `packages/core` must run unchanged in Deno, Node and the browser: no Node-
  only or browser-only APIs in the files you own.

---

## 4. API contract with the frontend

Put these types in `packages/core/api.ts` so both sides import the same
definitions. Every function needs the anonymous JWT except `hazards`,
`hazard` and `export`, which are public and read-only (with a JWT, `hazards`
also returns the caller's pending hazards).

### 4.1 `POST ingest`

```ts
type IngestRequest = {
  trip: {
    id: string;                       // ^[A-Za-z0-9_-]{1,64}$
    startedAt: string;                // ISO
    vehicle: "car" | "bike" | "walk" | "bench";
    imuActive: boolean; cameraActive: boolean;
    mountShifts: number; pausedS: number;
  };
  events: IngestEvent[];              // 1-500
  passes: IngestPass[];               // 0-2000
};

type IngestEvent = {
  clientId: string;                   // uuid, idempotency key
  kind: "paired" | "camera" | "imu";
  category: "pothole" | "crack";
  recordedAt: string;                 // ISO or epoch ms
  lat: number; lon: number; accuracyM: number | null;
  projected: boolean;
  heading: number | null; speedKmh: number | null;
  peakG?: number; troughG?: number; p2pG?: number; durationS?: number;
  gyroPeakDps?: number | null;
  shape?: "pothole" | "bump" | "spike";
  severityScore?: number;
  imuWindow?: number[];               // 64-256 values
  modelClass?: "pothole" | "crack" | null; modelConf?: number | null;
  hasPhoto: boolean;
};

type IngestPass = {
  hazardId: number; passedAt: string; // rounded to the minute
  hit: boolean; imuActive: boolean; cameraActive: boolean;
};

type IngestResponse = {
  accepted: number; duplicates: number; clustered: number;
  bumpsLogged: number; inFeatureZone: number;
  newCandidates: number; newlyConfirmed: number; merged: number;
  passes: number;
  photoUploads: { clientId: string; uploadUrl: string }[]; // signed, 10 min
  results: { clientId: string; hazardId: number | null; outcome: string }[];
};
```

- IMU fields are required when `kind` is `paired` or `imu`, and must be absent
  when `kind` is `camera`. Model fields are required when `kind` is `paired` or
  `camera`.
- JSON fields are camelCase (`speedKmh`); database columns are snake_case
  (`speed_kmh`). `spec.md` 20.1 lists the rules by column name, and they apply
  to the matching JSON field.
- On a validation error, return 400 with `{ error: "events[3]: speedKmh must
  be a number between 0 and 200" }`. The whole batch is rejected; nothing is
  written.
- Re-sending the same `clientId` is not an error: count it in `duplicates`.
- The frontend uploads each photo to its `uploadUrl` (JPEG or WebP, at most
  400 KB). After the upload, `photo_path` on the event is set.

### 4.2 Other endpoints

| Function | Method | Request | Response |
|---|---|---|---|
| `report` | POST | `{ clientId, category, lat, lon, approxLocation, notes?, hasPhoto, sameAsHazardId?, recurrenceOf? }` | `{ reportId: "IL-XXXX", hazardId, uploadUrl?, nearby: HazardSummary[] }` |
| `vote` | POST | `{ hazardId, vote: "still_there" \| "fixed" \| "not_pothole", reason? }` | `HazardSummary` |
| `hazards` | GET | `bbox=w,s,e,n&category=&status=&since=` | `HazardSummary[]` |
| `hazard` | GET | `id` | `HazardDetail` |
| `export` | GET | `format=csv\|geojson&category=&severity=&status=&since=` | file |
| `delete-me` | POST | none | `{ deleted: Record<string, number> }` |
| `moderate` | POST | `{ action, ... }` (moderators only) | result |

```ts
type HazardSummary = {
  id: number; category: string;
  status: "candidate" | "confirmed" | "possibly_fixed";
  severity: "low" | "medium" | "high" | null;
  lat: number; lon: number; heading: number | null;
  trips: number; devices: number;
  firstSeen: string; lastSeen: string;   // dates only, YYYY-MM-DD
  aiVerified: boolean; mine: boolean;
};
type HazardDetail = HazardSummary & {
  score: number;
  scoreParts: { model: number; crowd: number; shape: number; recency: number };
  severityScore: number | null;
  photoUrl: string | null;               // signed, 1 h
  confirmedAt: string | null;            // date only
  merges: { gone: number; mergedAt: string }[];
};
```

Status codes: 200 ok, 400 bad input, 401 no or bad JWT, 403 blocked device
or not a moderator, 404 not found, 429 rate limited (with `Retry-After`),
500 server error with no internal details.

---

## 5. Rules you implement (summary of spec.md 10-11)

Every number below comes from `params.ts`.

### 5.1 Ingest pipeline, per event, in one transaction

1. If `(device_id, client_id)` exists, it is a duplicate; skip it.
2. If the device is blocked, store it with outcome `rejected_blocked` and stop.
3. If the shape is `bump`, store it as `bump_logged` (it feeds auto zones) and
   stop.
4. If it is within 15 m of an active feature zone, store it as
   `feature_zone` and stop.
5. Find the nearest live hazard of the same category within 15 m and 45 deg
   of heading (an unknown heading matches): status `confirmed` or
   `possibly_fixed`, or `candidate` with a hit in the last 30 days. Attach.
6. Otherwise, create a `candidate`.
7. Recompute every touched hazard, then run the twin merge until nothing
   changes.

**Locking:** take `pg_advisory_xact_lock` on the event's ~50 m geohash cell and
its 8 neighbours, in sorted order to avoid deadlocks. Don't use one global
lock.

### 5.2 Recompute

- **Centre:** mean position, with paired and IMU events weighted 2 and
  camera-only events weighted 1.
- **Heading:** circular mean.
- **`trips`:** distinct `(device_id, trip_id)` pairs with a qualifying hit in
  the last 30 days. For potholes, qualifying means a pothole-shaped IMU hit or
  a paired event; for cracks, a camera hit with conf >= 0.40.
- **`T`** (used in the score): weighted trips. Camera-only, low-accuracy,
  manual and devices younger than 24 h count 0.5.
- **Severity:** the mean `severity_score` of pothole-shaped hits; `null` if
  there are only spikes.

### 5.3 Score and gates

```
S = 0.40 * model + 0.25 * crowd + 0.25 * shape + 0.10 * recency
crowd   = 1 - exp(-0.5 * (T - 1))
shape   (pothole) = 0.6 * mean pairwise DTW sim + 0.4 * share of pothole-shaped IMU hits
shape   (crack)   = share of camera-on passes where the model also saw a crack
recency = 1.0 if newest hit < 7 d, linear to 0 at 30 d
```

Confirmed only if all four hold:

1. A detection of the same class with conf >= 0.40.
2. >= 2 distinct devices.
3. For potholes, pothole-shaped hits from >= 2 distinct devices.
4. S >= 0.70.

These worked examples must pass as unit tests, to 3 decimals:

| Case | model | T | shape | recency | S | Result |
|---|---|---|---|---|---|---|
| A | 0.82 | 3 | 0.78 | 1.0 | 0.781 | confirmed |
| B | 0.55 | 2 | 0.70 | 1.0 | 0.593 | pending |
| C | 0.00 | 3 | 0.20 | 1.0 | 0.308 | pending (gate 1) |
| D | 0.90 | 2 | 0.85 | 1.0 | 0.771 | confirmed |
| E | 0.82 | 3 | 0.78 | 0.2 | 0.701 | confirmed |

### 5.4 DTW

For each window: resample by distance to 64 points over +-3 m, then
z-normalize (a standard deviation under 0.02 g counts as flat and gets
similarity 0). Compare with DTW using a Sakoe-Chiba band of 6 and
similarity `exp(-d / k)`, starting with `k = 8`. Two windows match when they
are within 15 m and 45 deg, within 30 days, and similarity >= 0.6.

### 5.5 Twin merge

After a recompute, look for another live hazard of the same category within
15 m and 45 deg. Keep the confirmed one if exactly one is confirmed,
otherwise the lower ID. Move its events, passes and votes to the kept hazard,
delete the other, log the merge in `hazard_merges`, recompute the kept
hazard, and check it again.

### 5.6 Status machine

| From | To | When |
|---|---|---|
| candidate | confirmed | The gates in 5.3 pass |
| candidate | expired | 30 days with no hits (housekeeping) |
| confirmed | possibly_fixed | The last 5 passes from distinct trips all have `hit: false` (with the sensors active) |
| possibly_fixed | confirmed | A new qualifying hit; also clears the hazard's passes |
| possibly_fixed | archived | 14 days with no hit, or 1 `fixed` vote |
| any public | archived | 3 `fixed` votes from distinct devices |
| any | dismissed | 3 `not_pothole` votes from distinct devices, or a moderator; creates a feature zone |

`confirmed_at` is set the first time a hazard is confirmed and never changes
after that.

### 5.7 Feature zones

- **Auto:** 3 or more distinct trips with bump-shaped events within 15 m in
  30 days, and no camera pothole detection there. Created by housekeeping.
- **Votes / moderator:** see 5.6.
- A vote-made zone gets `under_review = true` if 3 or more new paired events
  land inside it within 30 days. It does not reopen automatically.

### 5.8 Manual reports

- Pothole and crack reports attach like events: they count 0.5 in `T` and
  add nothing to the model or shape terms.
- Other categories go public once 2 distinct devices report them within 25 m
  and 7 days, with `ai_verified = false`. They expire after 7 days with no new
  report.
- `report` returns hazards of the same category within 25 m as `nearby`, so
  the frontend can show the duplicate prompt.

### 5.9 Votes

One vote per device per hazard per vote type per day. A vote is accepted only
if the hazard is public (or the device's own candidate).

---

## 6. Database

Use the schema in `spec.md` section 19 as the starting migration. Add or
change columns in new migrations; never edit a migration that has already
been applied on staging.

### 6.1 RLS (must have tests)

| Table | Anonymous public | Authenticated device | Writes |
|---|---|---|---|
| `hazards` | `confirmed`, `possibly_fixed` only | + its own `candidate` hazards | service role only (Edge Functions) |
| `events`, `passes`, `trips`, `votes` | none | its own rows | Edge Functions only |
| `feature_zones`, `hazard_merges` | non-identifying columns | same | moderators / Edge Functions |
| `devices` | none | its own row | Edge Functions only |
| Storage `photos` | none | none (signed URLs only) | signed upload URL from `ingest` / `report` |

### 6.2 Privacy rules (from spec.md 16; don't relax them)

- Public responses and exports never include device IDs, trip IDs, event
  times or event positions; dates are shown to the day only.
- Passes have no coordinates; reject any that do.
- Photos are served only through 1-hour signed URLs, and only for public
  hazards.
- `delete-me` removes the device's events, windows, photos, passes, votes,
  manual reports and trips, recomputes every hazard it touched, then deletes
  the auth user.
- Simulator data must be flagged `is_simulated` and must never be written to
  production.

### 6.3 Housekeeping job (every 15 min)

Runs the expiry and archive transitions in 5.6, creates auto zones (5.7), and
expires other-category community hazards after 7 days. It must be safe to run
twice in a row (idempotent).

---

## 7. Validation and abuse limits

Validate every field of every request before touching the database, using
`validate.ts`. The full table is in `spec.md` 20.1. The most important rules:

- `events`: 1-500; `passes`: 0-2000; `imuWindow`: 64-256 finite values in
  -16..16.
- `recordedAt`: not more than 5 min in the future and not older than 90 days.
- `lat`/`lon` ranges; `heading` 0..360 or null; `speedKmh` 0..200 or null;
  `modelConf` 0..1.
- `notes`: at most 500 characters, plain text, stored as-is and escaped on
  output.
- Unknown fields: reject them. This catches typos in the frontend early.

Rate limits per device: 300 events/h, 2000 passes/h, 30 reports/day, 100
votes/day. Return 429 with `Retry-After` when exceeded. Per IP: at most 20 new
anonymous sign-ins per day (Supabase auth settings).

---

## 8. Simulator (CLI) and seed

- `tools/simulate`: `npm run simulate -- --vehicles-per-route 3 --speedup 8
  --minutes 10 --repair-after 3 --seed 1 [--reset]`. It posts to **staging**
  through the real `ingest` function. Behavior follows `spec.md` 15.1: routes
  from `demo/routes.geojson`; seeded potholes, cracks, one speed bump per
  route; rocks on about 15% of laps; an 85% chance of hitting each pothole;
  2.5 m GPS noise; a camera hit rate of 0.7 with conf N(0.62, 0.10); one
  repair after N minutes.
- It must refuse to run if the target URL is not the staging project.
- `--reset` deletes hazards that only `is_simulated` devices ever reported.
- At the end, print a tally: jolts (rocks, bumps), new spots, confirmed,
  merged, possibly fixed, failed uploads.
- The in-browser crowd demo uses `cluster.ts` and `score.ts` directly, so
  keep them free of database calls. Put pure logic in `packages/core` and the
  SQL and transactions in the function.

---

## 9. Golden test harness

`tools/golden/`: runs Bus `tools/replay/detector.py` (Python 3, standard
library only) and the frontend's `detector.ts` on the same input files, and
fails if the events differ (count, shape, severity, `p2p_g` within 1e-4).
You build the harness; your teammate makes `detector.ts` pass it. Copy the
needed Bus files into `tools/golden/bus/` with a note saying where they came
from.

---

## 10. Order of work

1. Supabase projects (staging + production), anonymous auth, local CLI
   setup, `.env.example`.
2. Schema migration + RLS + RLS tests.
3. `api.ts` types and `validate.ts` with tests. Share them with your
   teammate early so the frontend can build against them.
4. `ingest`: idempotency and attach/create, without the score at first.
   Then `hazards` and `hazard`, so the frontend map works end to end.
5. `dtw.ts`, `score.ts` and the status machine, with the worked examples as
   tests.
6. Twin merge, passes, possibly fixed, housekeeping.
7. Feature zones, `vote`, `report` (manual reports + duplicates).
8. CLI simulator + staging seed.
9. Rate limits, `delete-me`, `export`, `moderate`.
10. Golden test harness.
11. API test suite complete; load test with the simulator (20+ vehicles at
    30x) and fix anything slow.

---

## 11. Definition of done (backend)

- [ ] Migrations apply cleanly to a fresh local Supabase and to staging.
- [ ] RLS tests show: the public sees only confirmed and possibly_fixed;
  devices can't read each other's rows; only Edge Functions write.
- [ ] Worked examples A-E pass; each gate fails its own case on its own.
- [ ] Re-sending a batch gives `duplicates = n` and no new rows.
- [ ] A bump never attaches; a zone suppresses; distinct trips count once;
  a twin merge keeps the confirmed hazard.
- [ ] 5 clean passes give possibly_fixed; a hit brings it back to confirmed
  and clears passes.
- [ ] Validation rejects every out-of-range field with a message naming the
  field.
- [ ] Rate limits return 429.
- [ ] Export gives valid CSV and GeoJSON with no identifying fields.
- [ ] `delete-me` removes everything listed in 6.2 and recomputes hazards.
- [ ] The simulator on staging shows a confirm, a rock not confirming, a bump
  ignored, a merge, and possibly fixed; it refuses production.
- [ ] No secrets in the repo; no co-author or attribution lines anywhere in
  git history or PRs.
