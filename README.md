# RoadWatch backend

This repository contains backend-owned RoadWatch components: shared validation,
clustering, scoring and DTW logic in `packages/core`, plus Supabase schema and
Edge Functions in `supabase/`.

All exported locations and dates follow the privacy rules in the RoadWatch
specification. Exported data is community-reported, may be incomplete, and is
not an official record.

## Local development

Requirements: Node.js 20.19+ (or 22.12+), npm, Deno 2, Docker, and the
Supabase CLI.

```sh
npm install
npm test
npm run typecheck
deno task check:functions
supabase start
supabase db reset
supabase test db
```

Copy `.env.example` to `.env` for local tools. Never use a production
service-role key in the browser or commit credentials. Edge Functions read
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` from their
runtime environment.

The migration schedules the idempotent database `housekeeping` job every 15
minutes. The Edge Function is an internal manual trigger; set
`HOUSEKEEPING_SECRET` in its environment and send it in
`x-housekeeping-secret`.

## API functions

The Supabase functions provide ingest, manual reports, votes, public hazard
queries, export, user-data deletion, moderation, and housekeeping. All write
requests require a valid anonymous Supabase JWT. Photo storage is private;
uploads and public photo reads use short-lived signed URLs.

The load simulator and golden detector harness are not included in this
backend branch yet; both depend on route and recording assets supplied by the
team.
