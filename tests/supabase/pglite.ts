// Runs the real Supabase migrations in PGlite (Postgres compiled to WebAssembly,
// with PostGIS), so the database functions can be tested with `npm test` and no
// Docker. Only the parts of Supabase the migrations touch are stubbed: the roles,
// auth.users and auth.uid(), the storage bucket table and pg_cron.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import type { RpcCall } from "../../packages/core/rescore.js";

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "../../supabase", "migrations");

const supabaseStubs = `
create role anon;
create role authenticated;
create role service_role;
create schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
-- Mirror Supabase's default table grants so every migration must revoke client access explicitly.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create schema auth;
create table auth.users (id uuid primary key, email text, is_anonymous boolean default true);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean,
  file_size_limit bigint, allowed_mime_types text[]);
create schema cron;
create table cron.job (jobid bigserial primary key, jobname text, schedule text, command text);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as
  $$ insert into cron.job (jobname, schedule, command) values (job_name, schedule, command) returning jobid $$;
create function cron.unschedule(job_id bigint) returns boolean language sql as
  $$ delete from cron.job where jobid = job_id returning true $$;
grant usage on schema public to anon, authenticated, service_role;
`;

export async function createTestDb(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { postgis } });
  await db.exec(supabaseStubs);
  await db.exec("create extension postgis with schema extensions;");
  for (const file of readdirSync(migrationsDir).filter((name: string) => name.endsWith(".sql")).sort()) {
    // pg_cron is a real extension on Supabase; here the cron schema is stubbed.
    const sql = readFileSync(join(migrationsDir, file), "utf8")
      .replace("create extension if not exists pg_cron;", "")
      .replace("create extension if not exists postgis with schema extensions;", "");
    await db.exec(sql);
  }
  return db;
}

/** Same shape as Supabase's `db.rpc(name, args)`, used by packages/core/rescore.ts. */
export function pgliteRpc(db: PGlite): RpcCall {
  // Like PostgREST, look up each argument's type so jsonb arguments arrive as jsonb.
  const argumentTypes = new Map<string, Map<string, string>>();
  async function typesFor(name: string): Promise<Map<string, string>> {
    let types = argumentTypes.get(name);
    if (!types) {
      const result = await db.query<{ name: string; type: string }>(
        `select unnest(p.proargnames) as name,
                unnest(p.proargtypes::regtype[])::text as type
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = $1`, [name]);
      types = new Map(result.rows.map((row) => [row.name, row.type]));
      argumentTypes.set(name, types);
    }
    return types;
  }
  return async (name, args) => {
    const types = await typesFor(name);
    const keys = Object.keys(args);
    const values = keys.map((key) => {
      const value = args[key];
      return value !== null && typeof value === "object" ? JSON.stringify(value) : value;
    });
    const call = `public.${name}(${keys.map((key, index) =>
      `${key} => $${index + 1}::${types.get(key) ?? "text"}`).join(", ")})`;
    const result = await db.query<{ r: unknown }>(`select ${call} as r`, values);
    return result.rows[0]?.r ?? null;
  };
}

/** A fake phone: an anonymous auth user plus its device row, made `ageDays` ago. */
export async function createDevice(db: PGlite, id: string, ageDays = 10): Promise<string> {
  await db.query("insert into auth.users (id) values ($1)", [id]);
  await db.query(
    "insert into public.devices (id, created_at) values ($1, now() - make_interval(days => $2))",
    [id, ageDays]
  );
  return id;
}
