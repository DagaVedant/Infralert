# RoadWatch backend

This repository contains the RoadWatch frontend in `app/`, shared backend
validation, clustering, scoring and DTW logic in `packages/core`, and the
Supabase schema and Edge Functions in `supabase/`.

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

## Frontend

```sh
cd app
npm install
cp .env.example .env
npm run dev
npm test
npm run typecheck
npm run build
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `app/.env` to connect
the app to Supabase. Only the public anon key belongs in frontend configuration;
never expose the service-role key. When connected, the map/list/detail screens
read live hazards, votes and manual reports use anonymous Supabase auth, My
reports reads the signed-in device's reports, settings can delete the account's
server data, and community hazard export downloads GeoJSON. Without these
frontend variables the existing mock-backed demo remains available.

Photo uploads are intentionally unavailable in connected mode until the app
can select, validate, and upload a real image. The drive recorder, moderation
screens, and personal-data export are not yet connected to backend workflows.

The migration schedules the idempotent database `housekeeping` job every 15
minutes. The Edge Function is an internal manual trigger; set
`HOUSEKEEPING_SECRET` in its environment and send it in
`x-housekeeping-secret`.

## API functions

The Supabase functions provide ingest, manual reports, votes, public hazard
queries, export, user-data deletion, moderation, and housekeeping. All write
requests require a valid anonymous Supabase JWT. Photo storage is private;
uploads and public photo reads use short-lived signed URLs.

The load simulator and golden detector harness are not included; both depend
on route and recording assets supplied by the team.
