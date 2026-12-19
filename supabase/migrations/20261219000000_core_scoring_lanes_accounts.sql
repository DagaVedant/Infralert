-- Scoring in packages/core, vehicle type and lane, accounts, moderator tools.
-- Issues #7, #8, #9, #25, #26, #28. Builds on the fix migrations of 2026-12-13 and 2026-12-17.
--
-- 1. Scoring, DTW shape matching and the status machine move to packages/core
--    (TypeScript), so the phone, the simulator and the server use one copy (#26).
--    SQL keeps only the aggregates (centre, heading, hits, first and last seen),
--    hands the evidence to TS with hazard_evidence(), and stores the TS result with
--    apply_hazard_summary(). The edge functions call both after every change.
--    The pass trigger from 20261217000000 goes away: TS now decides possibly fixed
--    and reopening for every hazard an upload passes (same rules: 5 clean passes
--    from 5 devices, a hit pass reopens).
-- 2. Vehicle type per trip and lane per event and hazard (#8).
-- 3. Optional account: user_settings synced between phones (#9).
-- 4. Data export for one device (#7), moderator hide, reopen and merge (#28).
-- 5. Fixes found while testing:
--    - low_accuracy was set when accuracy was BETTER than 25 m
--    - a pass for a merged or deleted hazard failed the whole upload
--    - severity (low, medium, high) was never stored
--    - manual reports ignored "same hazard" and "new or worse"
--    - votes allowed one of each kind per calendar day instead of one per 24 h

-- ---------------------------------------------------------------------------
-- New columns and tables
-- ---------------------------------------------------------------------------

alter table public.trips add column vehicle_type text
  check (vehicle_type is null or vehicle_type in ('sedan', 'sports', 'suv', 'truck', 'motorcycle', 'bike'));

alter table public.events add column lane text
  check (lane is null or lane in ('left', 'middle', 'right', 'unknown'));

-- lane is only stored when at least 2 devices agree and they are a majority.
alter table public.hazards add column lane text
  check (lane is null or lane in ('left', 'middle', 'right'));
alter table public.hazards add column lane_devices int not null default 0
  check (lane_devices >= 0);

create index hazard_merges_gone_idx on public.hazard_merges (gone);
create index passes_device_trip_idx on public.passes (device_id, trip_id);

-- One vote per device per hazard per 24 h is checked inside apply_vote, because a
-- unique index can only express calendar days.
drop index if exists public.votes_one_per_day;
create index votes_hazard_device_time_idx on public.votes (hazard_id, device_id, created_at);

-- Settings that follow a signed-in person to a new phone (spec 30.7). Each person
-- can read and write only their own row. Anonymous users may use it too.
create table public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  vehicle_type text check (vehicle_type is null or vehicle_type in ('sedan', 'sports', 'suv', 'truck', 'motorcycle', 'bike')),
  settings jsonb not null default '{}'::jsonb
    check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 8192),
  age_confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.user_settings enable row level security;
create policy "user_settings_read_self" on public.user_settings
  for select to authenticated using (user_id = (select auth.uid()));
create policy "user_settings_insert_self" on public.user_settings
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "user_settings_update_self" on public.user_settings
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke all on public.user_settings from public, anon, authenticated;
grant select, insert, update on public.user_settings to authenticated;
grant all on public.user_settings to service_role;

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------

-- recordedAt arrives as an ISO string or epoch milliseconds (spec 20.1).
create or replace function public.client_time(p_value jsonb)
returns timestamptz
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when jsonb_typeof(p_value) = 'number'
    then to_timestamp((p_value #>> '{}')::double precision / 1000)
    else (p_value #>> '{}')::timestamptz end;
$$;
revoke all on function public.client_time(jsonb) from public, anon, authenticated;
grant execute on function public.client_time(jsonb) to service_role;

-- Sensor numbers rounded to 6 decimals. Postgres `real` refuses values smaller
-- than about 1e-38 instead of rounding them to 0, and one such value from a phone
-- would fail its whole upload.
create or replace function public.json_real(p_value text)
returns real
language sql
immutable
set search_path = public, pg_temp
as $$
  select round(p_value::numeric, 6)::real;
$$;
revoke all on function public.json_real(text) from public, anon, authenticated;
grant execute on function public.json_real(text) to service_role;

-- Follows the merge log to the hazard that now holds an old hazard's history.
-- Returns null when the hazard was deleted.
create or replace function public.resolve_hazard_id(p_hazard_id bigint)
returns bigint
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  current_id bigint := p_hazard_id;
  next_id bigint;
  steps integer := 0;
begin
  loop
    if current_id is null then return null; end if;
    if exists (select 1 from public.hazards where id = current_id) then return current_id; end if;
    select kept into next_id from public.hazard_merges
    where gone = current_id order by merged_at desc limit 1;
    steps := steps + 1;
    if next_id is null or steps > 50 then return null; end if;
    current_id := next_id;
  end loop;
end;
$$;
revoke all on function public.resolve_hazard_id(bigint) from public, anon, authenticated;
grant execute on function public.resolve_hazard_id(bigint) to service_role;

-- ---------------------------------------------------------------------------
-- Aggregates only. Scores and status come from packages/core (TypeScript).
-- Returns false when the hazard no longer exists.
-- ---------------------------------------------------------------------------

drop trigger if exists passes_repair_check on public.passes;
drop function if exists public.check_repair_from_pass();
drop function public.recompute_hazard(bigint);
drop function public.dtw_similarity(real[], real[], integer, integer, double precision, double precision);

create function public.recompute_hazard(p_hazard_id bigint)
returns boolean
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  live_hits integer;
  center_lon double precision;
  center_lat double precision;
  heading_value double precision;
  earliest_hit timestamptz;
  latest_hit timestamptz;
begin
  perform 1 from public.hazards where id = p_hazard_id;
  if not found then return false; end if;

  select count(*) into live_hits
  from public.events e
  join public.devices d on d.id = e.device_id
  where e.hazard_id = p_hazard_id and not d.blocked;

  if live_hits = 0 then
    if not exists (select 1 from public.events where hazard_id = p_hazard_id) then
      -- Nothing left at all (for example after delete my data): remove it.
      delete from public.hazards where id = p_hazard_id;
      return false;
    end if;
    -- Only blocked devices are left: keep the rows, count nothing.
    update public.hazards set hits = 0 where id = p_hazard_id;
    return true;
  end if;

  -- Centre: IMU-backed hits count twice as much as camera or manual ones.
  select
    sum(st_x(e.geom::geometry) * case when e.kind in ('paired', 'imu') then 2.0 else 1.0 end)
      / sum(case when e.kind in ('paired', 'imu') then 2.0 else 1.0 end),
    sum(st_y(e.geom::geometry) * case when e.kind in ('paired', 'imu') then 2.0 else 1.0 end)
      / sum(case when e.kind in ('paired', 'imu') then 2.0 else 1.0 end),
    mod((degrees(atan2(avg(sin(radians(e.heading))), avg(cos(radians(e.heading))))) + 360)::numeric, 360)::double precision,
    min(e.recorded_at),
    max(e.recorded_at)
  into center_lon, center_lat, heading_value, earliest_hit, latest_hit
  from public.events e
  join public.devices d on d.id = e.device_id
  where e.hazard_id = p_hazard_id and not d.blocked;

  update public.hazards set
    geom = st_setsrid(st_makepoint(center_lon, center_lat), 4326)::extensions.geography,
    heading = heading_value,
    hits = live_hits,
    first_seen = earliest_hit,
    last_seen = latest_hit
  where id = p_hazard_id;
  return true;
end;
$$;
revoke all on function public.recompute_hazard(bigint) from public, anon, authenticated;
grant execute on function public.recompute_hazard(bigint) to service_role;

-- Everything packages/core/hazard.ts summarizeHazard() needs, as JSON.
-- Events and passes from blocked devices are left out (spec 20.2).
create or replace function public.hazard_evidence(p_hazard_id bigint)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object(
    'id', h.id,
    'category', h.category,
    'status', h.status,
    'statusChangedAtMs', floor(extract(epoch from h.status_changed_at) * 1000),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'deviceId', e.device_id,
        'tripId', e.trip_id,
        'kind', e.kind,
        'shape', e.shape,
        'modelClass', e.model_class,
        'modelConf', e.model_conf,
        'lowAccuracy', e.low_accuracy,
        'recordedAtMs', floor(extract(epoch from e.recorded_at) * 1000),
        'receivedAtMs', floor(extract(epoch from e.received_at) * 1000),
        'deviceCreatedAtMs', floor(extract(epoch from d.created_at) * 1000),
        'severityScore', e.severity_score,
        'vehicleType', t.vehicle_type,
        'imuWindow', to_jsonb(e.imu_window),
        'lane', e.lane
      ) order by e.id)
      from public.events e
      join public.devices d on d.id = e.device_id and not d.blocked
      left join public.trips t on t.device_id = e.device_id and t.id = e.trip_id
      where e.hazard_id = h.id
    ), '[]'::jsonb),
    'passes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'deviceId', p.device_id,
        'tripId', p.trip_id,
        'passedAtMs', floor(extract(epoch from p.passed_at) * 1000),
        'hit', p.hit,
        'imuActive', p.imu_active,
        'cameraActive', p.camera_active
      ) order by p.passed_at, p.device_id, p.trip_id)
      from public.passes p
      join public.devices d on d.id = p.device_id and not d.blocked
      where p.hazard_id = h.id
    ), '[]'::jsonb)
  )
  from public.hazards h
  where h.id = p_hazard_id;
$$;
revoke all on function public.hazard_evidence(bigint) from public, anon, authenticated;
grant execute on function public.hazard_evidence(bigint) to service_role;

-- Stores a HazardSummary computed in TypeScript. The status only changes if the
-- hazard still has the status the summary was computed from, so two uploads at
-- the same time cannot undo each other. Returns the status after the update.
create or replace function public.apply_hazard_summary(
  p_hazard_id bigint,
  p_expected_status text,
  p_summary jsonb
) returns text
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  current_status text;
  hazard_category text;
  new_status text := p_summary->>'status';
  live_statuses text[] := array['candidate', 'confirmed', 'possibly_fixed'];
begin
  select status, category into current_status, hazard_category
  from public.hazards where id = p_hazard_id for update;
  if not found then return null; end if;

  update public.hazards set
    trips = (p_summary->>'trips')::integer,
    devices = (p_summary->>'devices')::integer,
    severity_score = (p_summary->>'severityScore')::real,
    severity = p_summary->>'severity',
    lane = case when p_summary->>'lane' in ('left', 'middle', 'right') then p_summary->>'lane' end,
    lane_devices = (p_summary->>'laneDevices')::integer
  where id = p_hazard_id;

  -- Only pothole and crack hazards have a model score (spec 11.5).
  if hazard_category in ('pothole', 'crack') then
    update public.hazards set
      score = least(1, greatest(0, (p_summary #>> '{score,score}')::real)),
      score_parts = (p_summary #> '{score,parts}')
        || jsonb_build_object('gates', p_summary #> '{score,gates}',
                              'weightedTrips', p_summary->'weightedTrips'),
      ai_verified = (p_summary->>'aiVerified')::boolean
    where id = p_hazard_id;
  end if;

  if current_status = p_expected_status
    and new_status is distinct from current_status
    and current_status = any(live_statuses)
    and new_status = any(live_statuses) then
    update public.hazards set
      status = new_status,
      status_changed_at = now(),
      status_note = p_summary->>'statusNote',
      confirmed_at = case when new_status = 'confirmed' then coalesce(confirmed_at, now()) else confirmed_at end
    where id = p_hazard_id;
    if coalesce((p_summary->>'clearPasses')::boolean, false) then
      delete from public.passes where hazard_id = p_hazard_id;
    end if;
    return new_status;
  end if;
  return current_status;
end;
$$;
revoke all on function public.apply_hazard_summary(bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.apply_hazard_summary(bigint, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Merging (spec 11.3), shared by uploads, manual reports and moderators
-- ---------------------------------------------------------------------------

create or replace function public.merge_hazard_pair(p_kept bigint, p_gone bigint)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  if p_kept = p_gone then return; end if;
  insert into public.hazard_merges (kept, gone) values (p_kept, p_gone)
  on conflict (kept, gone) do nothing;
  update public.events set hazard_id = p_kept where hazard_id = p_gone;
  delete from public.passes old_pass
  where old_pass.hazard_id = p_gone and exists (
    select 1 from public.passes kept_pass
    where kept_pass.hazard_id = p_kept
      and kept_pass.device_id = old_pass.device_id
      and kept_pass.trip_id = old_pass.trip_id
  );
  update public.passes set hazard_id = p_kept where hazard_id = p_gone;
  update public.votes set hazard_id = p_kept where hazard_id = p_gone;
  update public.reports set hazard_id = p_kept where hazard_id = p_gone;
  update public.reports set same_as_hazard_id = p_kept where same_as_hazard_id = p_gone;
  update public.reports set recurrence_of = p_kept where recurrence_of = p_gone;
  update public.feature_zones set hazard_id = p_kept where hazard_id = p_gone;
  -- confirmed_at is the first time either hazard was confirmed; it never resets.
  update public.hazards kept set confirmed_at = least(kept.confirmed_at, gone.confirmed_at)
  from public.hazards gone
  where kept.id = p_kept and gone.id = p_gone;
  delete from public.hazards where id = p_gone;
  perform public.recompute_hazard(p_kept);
end;
$$;
revoke all on function public.merge_hazard_pair(bigint, bigint) from public, anon, authenticated;
grant execute on function public.merge_hazard_pair(bigint, bigint) to service_role;

-- Merges a hazard with any live twin of the same category within 15 m and 45 deg,
-- repeating because the merged centre can move next to a third hazard.
-- Keeps the confirmed one if exactly one is confirmed, otherwise the older ID.
create or replace function public.merge_twins(p_hazard_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  current_id bigint := p_hazard_id;
  current_status text;
  twin_id bigint;
  twin_status text;
  merged integer := 0;
begin
  loop
    select status into current_status from public.hazards where id = current_id;
    if not found or current_status not in ('candidate', 'confirmed', 'possibly_fixed') then exit; end if;
    twin_id := null;
    select other.id, other.status into twin_id, twin_status
    from public.hazards current_hazard
    join public.hazards other on other.id <> current_hazard.id
      and other.category = current_hazard.category
      and other.status in ('candidate', 'confirmed', 'possibly_fixed')
      and st_dwithin(other.geom, current_hazard.geom, 15)
      and (
        current_hazard.heading is null or other.heading is null
        or least(abs(current_hazard.heading - other.heading),
                 360 - abs(current_hazard.heading - other.heading)) <= 45
      )
    where current_hazard.id = current_id
    order by st_distance(other.geom, current_hazard.geom), other.id
    limit 1;
    if twin_id is null then exit; end if;

    if current_status = 'confirmed' and twin_status <> 'confirmed' then
      perform public.merge_hazard_pair(current_id, twin_id);
    elsif twin_status = 'confirmed' and current_status <> 'confirmed' then
      perform public.merge_hazard_pair(twin_id, current_id);
      current_id := twin_id;
    else
      perform public.merge_hazard_pair(least(current_id, twin_id), greatest(current_id, twin_id));
      current_id := least(current_id, twin_id);
    end if;
    merged := merged + 1;
    exit when merged >= 20;
  end loop;
  return jsonb_build_object('kept', public.resolve_hazard_id(current_id), 'merged', merged);
end;
$$;
revoke all on function public.merge_twins(bigint) from public, anon, authenticated;
grant execute on function public.merge_twins(bigint) to service_role;

-- ---------------------------------------------------------------------------
-- Upload (ingest)
-- ---------------------------------------------------------------------------

create or replace function public.ingest_batch(
  p_device_id uuid,
  p_trip jsonb,
  p_events jsonb,
  p_passes jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  event_value jsonb;
  pass_value jsonb;
  event_geom extensions.geography;
  event_time timestamptz;
  target_hazard bigint;
  pass_hazard bigint;
  hazard_value bigint;
  merge_result jsonb;
  event_outcome text;
  photo_path_value text;
  lock_id bigint;
  device_blocked boolean;
  touched bigint[] := array[]::bigint[];
  final_touched bigint[] := array[]::bigint[];
  duplicate_count integer := 0;
  accepted_count integer := 0;
  clustered_count integer := 0;
  bump_count integer := 0;
  zone_count integer := 0;
  candidate_count integer := 0;
  pass_count integer := 0;
  skipped_pass_count integer := 0;
  merged_count integer := 0;
  result_rows jsonb := '[]'::jsonb;
  photo_rows jsonb := '[]'::jsonb;
begin
  insert into public.devices (id) values (p_device_id) on conflict (id) do nothing;
  select blocked into device_blocked from public.devices where id = p_device_id;
  insert into public.trips (id, device_id, started_at, vehicle, vehicle_type, imu_active, camera_active,
    mount_shifts, paused_s)
  values (
    p_trip->>'id', p_device_id, public.client_time(p_trip->'startedAt'), p_trip->>'vehicle',
    nullif(p_trip->>'vehicleType', ''),
    (p_trip->>'imuActive')::boolean, (p_trip->>'cameraActive')::boolean,
    (p_trip->>'mountShifts')::integer, (p_trip->>'pausedS')::integer
  )
  on conflict (device_id, id) do update set
    started_at = excluded.started_at,
    vehicle = excluded.vehicle,
    vehicle_type = excluded.vehicle_type,
    imu_active = excluded.imu_active,
    camera_active = excluded.camera_active,
    mount_shifts = excluded.mount_shifts,
    paused_s = excluded.paused_s;

  -- Same-device retries and nearby uploads from other devices wait for each other.
  for lock_id in
    select distinct hashtextextended(p_device_id::text || ':' || (event_row.value->>'clientId'), 0)
    from jsonb_array_elements(p_events) as event_row(value)
    order by 1
  loop
    perform pg_advisory_xact_lock(lock_id);
  end loop;
  for lock_id in
    with event_cells as (
      select
        floor((event_row.value->>'lon')::double precision * 111320
          * greatest(0.01, cos(radians((event_row.value->>'lat')::double precision))) / 50)::bigint as x,
        floor((event_row.value->>'lat')::double precision * 111320 / 50)::bigint as y
      from jsonb_array_elements(p_events) as event_row(value)
    ),
    lock_cells as (
      select hashtextextended((event_cells.x + x_offset)::text || ':' || (event_cells.y + y_offset)::text, 0) as id
      from event_cells
      cross join generate_series(-1, 1) as x_offsets(x_offset)
      cross join generate_series(-1, 1) as y_offsets(y_offset)
    )
    select distinct id from lock_cells order by id
  loop
    perform pg_advisory_xact_lock(lock_id);
  end loop;

  for event_value in select value from jsonb_array_elements(p_events)
  loop
    -- A retried upload returns the same answer as the first time.
    if exists (
      select 1 from public.events
      where device_id = p_device_id and client_id = (event_value->>'clientId')::uuid
    ) then
      duplicate_count := duplicate_count + 1;
      select photo_path, hazard_id, outcome into photo_path_value, target_hazard, event_outcome
      from public.events
      where device_id = p_device_id and client_id = (event_value->>'clientId')::uuid;
      target_hazard := public.resolve_hazard_id(target_hazard);
      if photo_path_value is not null then
        photo_rows := photo_rows || jsonb_build_array(jsonb_build_object(
          'clientId', event_value->>'clientId', 'path', photo_path_value));
      end if;
      result_rows := result_rows || jsonb_build_array(jsonb_build_object(
        'clientId', event_value->>'clientId', 'hazardId', target_hazard, 'outcome', event_outcome));
      continue;
    end if;

    event_geom := st_setsrid(st_makepoint(
      (event_value->>'lon')::double precision,
      (event_value->>'lat')::double precision
    ), 4326)::extensions.geography;
    event_time := public.client_time(event_value->'recordedAt');
    target_hazard := null;

    if device_blocked then
      event_outcome := 'rejected_blocked';
    elsif event_value->>'shape' = 'bump' then
      -- Speed bumps never become potholes (spec 11.4). They are kept so that
      -- housekeeping can turn repeated bumps into a feature zone.
      event_outcome := 'bump_logged';
    elsif exists (
      select 1 from public.feature_zones z where st_dwithin(z.geom, event_geom, 15)
    ) then
      event_outcome := 'feature_zone';
    else
      -- Spec 11.2: same category, within 15 m and 45 deg, live hazard.
      select h.id into target_hazard
      from public.hazards h
      where h.category = event_value->>'category'
        and (
          h.status in ('confirmed', 'possibly_fixed')
          or (h.status = 'candidate' and h.last_seen >= now() - interval '30 days')
        )
        and st_dwithin(h.geom, event_geom, 15)
        and (
          h.heading is null or event_value->>'heading' is null
          or least(
            abs(h.heading - (event_value->>'heading')::real),
            360 - abs(h.heading - (event_value->>'heading')::real)
          ) <= 45
        )
      order by st_distance(h.geom, event_geom), h.id
      limit 1;
      if target_hazard is null then
        insert into public.hazards (category, geom, heading, first_seen, last_seen)
        values (event_value->>'category', event_geom, public.json_real(event_value->>'heading'), event_time, event_time)
        returning id into target_hazard;
        candidate_count := candidate_count + 1;
      end if;
      event_outcome := 'clustered';
    end if;

    photo_path_value := case when event_outcome = 'clustered'
      and coalesce((event_value->>'hasPhoto')::boolean, false)
      then p_device_id::text || '/' || (event_value->>'clientId') else null end;
    insert into public.events (
      client_id, device_id, trip_id, kind, category, recorded_at, geom, accuracy_m,
      low_accuracy, projected, heading, speed_kmh, peak_g, trough_g, p2p_g, duration_s,
      gyro_peak_dps, shape, severity_score, imu_window, model_class, model_conf,
      photo_path, hazard_id, outcome, lane
    ) values (
      (event_value->>'clientId')::uuid, p_device_id, p_trip->>'id', event_value->>'kind',
      event_value->>'category', event_time, event_geom,
      public.json_real(event_value->>'accuracyM'),
      -- Low accuracy = worse than 25 m, or unknown (spec 11.5, half weight).
      coalesce(public.json_real(event_value->>'accuracyM') > 25, true),
      coalesce((event_value->>'projected')::boolean, false),
      public.json_real(event_value->>'heading'),
      public.json_real(event_value->>'speedKmh'),
      public.json_real(event_value->>'peakG'), public.json_real(event_value->>'troughG'),
      public.json_real(event_value->>'p2pG'), public.json_real(event_value->>'durationS'),
      public.json_real(event_value->>'gyroPeakDps'),
      event_value->>'shape', public.json_real(event_value->>'severityScore'),
      case when jsonb_typeof(event_value->'imuWindow') = 'array'
        then array(select public.json_real(sample) from jsonb_array_elements_text(event_value->'imuWindow') as w(sample))
        else null end,
      event_value->>'modelClass', public.json_real(event_value->>'modelConf'),
      photo_path_value, target_hazard, event_outcome,
      event_value->>'lane'
    );
    accepted_count := accepted_count + 1;
    if event_outcome = 'clustered' then clustered_count := clustered_count + 1; end if;
    if event_outcome = 'bump_logged' then bump_count := bump_count + 1; end if;
    if event_outcome = 'feature_zone' then zone_count := zone_count + 1; end if;
    -- A zone made by votes goes back to review when real pothole hits keep landing
    -- in it (spec 11.4). It does not reopen by itself.
    if event_outcome = 'feature_zone' and event_value->>'kind' = 'paired' then
      update public.feature_zones z set under_review = true
      where z.created_by = 'votes' and not z.under_review
        and st_dwithin(z.geom, event_geom, 15)
        and (
          select count(*) from public.events e
          where e.outcome = 'feature_zone' and e.kind = 'paired'
            and e.recorded_at >= now() - interval '30 days'
            and st_dwithin(e.geom, z.geom, 15)
        ) >= 3;
    end if;
    if photo_path_value is not null then
      photo_rows := photo_rows || jsonb_build_array(jsonb_build_object(
        'clientId', event_value->>'clientId', 'path', photo_path_value));
    end if;
    result_rows := result_rows || jsonb_build_array(jsonb_build_object(
      'clientId', event_value->>'clientId', 'hazardId', target_hazard, 'outcome', event_outcome));
    if target_hazard is not null then
      -- Move the centre now, so the next event in this batch clusters against it.
      perform public.recompute_hazard(target_hazard);
      touched := array_append(touched, target_hazard);
    end if;
  end loop;

  -- Passes: the phone says which known hazards it drove over (spec 11.7).
  -- A pass for a merged hazard is moved to the hazard that replaced it, and a pass
  -- for a deleted hazard is skipped instead of failing the whole upload.
  -- A blocked device adds no passes (issue #73).
  for pass_value in select value from jsonb_array_elements(p_passes)
  loop
    exit when device_blocked;
    pass_hazard := public.resolve_hazard_id((pass_value->>'hazardId')::bigint);
    if pass_hazard is null then
      skipped_pass_count := skipped_pass_count + 1;
      continue;
    end if;
    insert into public.passes (hazard_id, device_id, trip_id, passed_at, hit, imu_active, camera_active)
    values (
      pass_hazard, p_device_id, p_trip->>'id',
      date_trunc('minute', public.client_time(pass_value->'passedAt')),
      (pass_value->>'hit')::boolean, (pass_value->>'imuActive')::boolean,
      (pass_value->>'cameraActive')::boolean
    )
    on conflict (hazard_id, device_id, trip_id) do update set
      passed_at = excluded.passed_at, hit = excluded.hit,
      imu_active = excluded.imu_active, camera_active = excluded.camera_active;
    pass_count := pass_count + 1;
    touched := array_append(touched, pass_hazard);
  end loop;

  -- Twin merge for every hazard this upload touched (spec 11.3).
  for hazard_value in select distinct unnest(touched) order by 1
  loop
    hazard_value := public.resolve_hazard_id(hazard_value);
    if hazard_value is null then continue; end if;
    merge_result := public.merge_twins(hazard_value);
    merged_count := merged_count + (merge_result->>'merged')::integer;
  end loop;

  -- The edge function rescores these with packages/core.
  select coalesce(array_agg(distinct resolved order by resolved), array[]::bigint[])
  into final_touched
  from (select public.resolve_hazard_id(id) as resolved from unnest(touched) as t(id)) r
  where resolved is not null;

  return jsonb_build_object(
    'accepted', accepted_count,
    'duplicates', duplicate_count,
    'clustered', clustered_count,
    'bumpsLogged', bump_count,
    'inFeatureZone', zone_count,
    'newCandidates', candidate_count,
    'merged', merged_count,
    'passes', pass_count,
    'passesSkipped', skipped_pass_count,
    'photoUploads', photo_rows,
    'results', result_rows,
    'touchedHazards', to_jsonb(final_touched)
  );
end;
$$;
revoke all on function public.ingest_batch(uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_batch(uuid, jsonb, jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Manual reports (spec 12)
-- ---------------------------------------------------------------------------

create or replace function public.submit_manual_report(
  p_device_id uuid,
  p_client_id uuid,
  p_category text,
  p_lat double precision,
  p_lon double precision,
  p_approx_location boolean,
  p_notes text,
  p_has_photo boolean,
  p_same_as_hazard_id bigint,
  p_recurrence_of bigint,
  p_radius_m double precision,
  p_window_seconds integer,
  p_min_devices integer
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  point_value extensions.geography;
  target_hazard bigint;
  same_as_value bigint;
  recurrence_value bigint;
  duplicate_of bigint;
  event_outcome text := 'clustered';
  manual_trip text;
  photo_path_value text;
  report_code_value text;
  nearby_value jsonb;
  merge_result jsonb;
  _report_attempt integer;
  is_model_category boolean := p_category in ('pothole', 'crack');
begin
  insert into public.devices (id) values (p_device_id) on conflict (id) do nothing;
  if exists (select 1 from public.devices where id = p_device_id and blocked) then
    raise exception 'device blocked';
  end if;
  if exists (select 1 from public.reports where device_id = p_device_id and client_id = p_client_id) then
    return (
      select jsonb_build_object('reportId', report_code, 'hazardId', public.resolve_hazard_id(hazard_id),
        'duplicateOf', public.resolve_hazard_id(same_as_hazard_id),
        'uploadPath', photo_path, 'nearby', '[]'::jsonb)
      from public.reports where device_id = p_device_id and client_id = p_client_id
    );
  end if;
  point_value := st_setsrid(st_makepoint(p_lon, p_lat), 4326)::extensions.geography;
  perform pg_advisory_xact_lock(hashtextextended(round(p_lat::numeric, 3)::text || ':' || round(p_lon::numeric, 3)::text, 0));

  -- "Same hazard": attach to it if it is still live, the same category and close.
  same_as_value := public.resolve_hazard_id(p_same_as_hazard_id);
  if same_as_value is not null and not exists (
    select 1 from public.hazards h
    where h.id = same_as_value and h.category = p_category
      and h.status in ('candidate', 'confirmed', 'possibly_fixed')
      and st_dwithin(h.geom, point_value, 2 * p_radius_m)
  ) then
    same_as_value := null;
  end if;
  recurrence_value := public.resolve_hazard_id(p_recurrence_of);

  if recurrence_value is not null then
    -- "New or worse": always a new hazard, linked to the old one.
    target_hazard := null;
  elsif same_as_value is not null then
    target_hazard := same_as_value;
    duplicate_of := same_as_value;
  elsif is_model_category and exists (
    select 1 from public.feature_zones z where st_dwithin(z.geom, point_value, 15)
  ) then
    event_outcome := 'feature_zone';
  elsif is_model_category then
    -- A manual pothole or crack attaches like an event (spec 12, 11.2).
    select h.id into target_hazard
    from public.hazards h
    where h.category = p_category
      and (h.status in ('confirmed', 'possibly_fixed')
        or (h.status = 'candidate' and h.last_seen >= now() - interval '30 days'))
      and st_dwithin(h.geom, point_value, 15)
    order by st_distance(h.geom, point_value), h.id
    limit 1;
  else
    -- Debris, signals, animals, other: 25 m and 7 days (spec 12).
    select h.id into target_hazard
    from public.hazards h
    where h.category = p_category
      and h.status in ('candidate', 'confirmed', 'possibly_fixed')
      and h.last_seen >= now() - make_interval(secs => p_window_seconds)
      and st_dwithin(h.geom, point_value, p_radius_m)
    order by st_distance(h.geom, point_value), h.id
    limit 1;
  end if;
  if target_hazard is null and event_outcome = 'clustered' then
    insert into public.hazards (category, geom, first_seen, last_seen)
    values (p_category, point_value, now(), now())
    returning id into target_hazard;
  end if;

  manual_trip := 'manual-' || replace(p_client_id::text, '-', '');
  insert into public.trips (id, device_id, started_at, vehicle, imu_active, camera_active)
  values (manual_trip, p_device_id, now(), 'walk', false, false)
  on conflict (device_id, id) do nothing;
  photo_path_value := case when p_has_photo and target_hazard is not null
    then p_device_id::text || '/' || p_client_id::text else null end;
  insert into public.events (
    client_id, device_id, trip_id, kind, category, recorded_at, geom, accuracy_m,
    low_accuracy, projected, notes, photo_path, hazard_id, outcome
  ) values (
    p_client_id, p_device_id, manual_trip, 'manual', p_category, now(), point_value,
    null, true, p_approx_location, p_notes, photo_path_value, target_hazard, event_outcome
  );
  -- 8 random characters, retried on the rare collision (issue #77).
  for _report_attempt in 1..8 loop
    begin
      report_code_value := 'IA-' || upper(substr(md5(random()::text || clock_timestamp()::text || p_client_id::text), 1, 8));
      insert into public.reports (
        report_code, client_id, device_id, category, geom, approx_location, notes,
        photo_path, same_as_hazard_id, recurrence_of, hazard_id
      ) values (
        report_code_value, p_client_id, p_device_id, p_category, point_value, p_approx_location,
        p_notes, photo_path_value, same_as_value, recurrence_value, target_hazard
      );
      exit;
    exception when unique_violation then
      if _report_attempt = 8 then raise; end if;
    end;
  end loop;

  if target_hazard is not null then
    perform public.recompute_hazard(target_hazard);
    -- Other categories have no model: 2 devices within 25 m and 7 days make them
    -- public, labeled as community reported (spec 12). Accounts under 24 hours old
    -- do not count (issue #75).
    if not is_model_category and (
      select count(distinct r.device_id) from public.reports r
      join public.devices d on d.id = r.device_id
      where r.hazard_id = target_hazard and r.created_at >= now() - make_interval(secs => p_window_seconds)
        and d.created_at <= now() - interval '24 hours'
    ) >= p_min_devices then
      update public.hazards set status = 'confirmed', confirmed_at = coalesce(confirmed_at, now()),
        status_changed_at = now(), ai_verified = false
      where id = target_hazard and status = 'candidate';
    end if;
    if recurrence_value is null then
      merge_result := public.merge_twins(target_hazard);
      target_hazard := (merge_result->>'kept')::bigint;
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', h.id, 'category', h.category, 'status', h.status, 'severity', h.severity,
    'lat', st_y(h.geom::geometry), 'lon', st_x(h.geom::geometry), 'heading', h.heading,
    'trips', h.trips, 'devices', h.devices,
    'firstSeen', to_char(h.first_seen at time zone 'UTC', 'YYYY-MM-DD'),
    'lastSeen', to_char(h.last_seen at time zone 'UTC', 'YYYY-MM-DD'),
    'aiVerified', h.ai_verified, 'mine', false, 'lane', h.lane
  ) order by st_distance(h.geom, point_value)), '[]'::jsonb)
  into nearby_value from public.hazards h
  where h.category = p_category
    and h.id is distinct from target_hazard
    and st_dwithin(h.geom, point_value, p_radius_m)
    and h.status in ('confirmed', 'possibly_fixed');
  return jsonb_build_object(
    'reportId', report_code_value,
    'hazardId', target_hazard,
    'duplicateOf', duplicate_of,
    'uploadPath', photo_path_value,
    'nearby', nearby_value
  );
end;
$$;
revoke all on function public.submit_manual_report(uuid, uuid, text, double precision, double precision, boolean, text, boolean, bigint, bigint, double precision, integer, integer) from public, anon, authenticated;
grant execute on function public.submit_manual_report(uuid, uuid, text, double precision, double precision, boolean, text, boolean, bigint, bigint, double precision, integer, integer) to service_role;

-- Hazards near a point, for the "is this the same hazard?" prompt before a
-- manual report (spec 12). Public hazards plus the caller's own candidates.
create or replace function public.nearby_hazards(
  p_lat double precision,
  p_lon double precision,
  p_category text,
  p_radius_m double precision,
  p_device_id uuid default null
) returns jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', h.id, 'category', h.category, 'status', h.status, 'severity', h.severity,
    'lat', st_y(h.geom::geometry), 'lon', st_x(h.geom::geometry), 'heading', h.heading,
    'trips', h.trips, 'devices', h.devices,
    'firstSeen', to_char(h.first_seen at time zone 'UTC', 'YYYY-MM-DD'),
    'lastSeen', to_char(h.last_seen at time zone 'UTC', 'YYYY-MM-DD'),
    'aiVerified', h.ai_verified, 'mine', h.status = 'candidate', 'lane', h.lane,
    'distanceM', round(st_distance(h.geom, point_value.geom)::numeric, 1)
  ) order by st_distance(h.geom, point_value.geom), h.id), '[]'::jsonb)
  from (select st_setsrid(st_makepoint(p_lon, p_lat), 4326)::extensions.geography as geom) point_value
  join public.hazards h on st_dwithin(h.geom, point_value.geom, p_radius_m)
  where h.category = p_category
    and (
      h.status in ('confirmed', 'possibly_fixed')
      or (h.status = 'candidate' and p_device_id is not null and exists (
        select 1 from public.events e where e.hazard_id = h.id and e.device_id = p_device_id))
    );
$$;
revoke all on function public.nearby_hazards(double precision, double precision, text, double precision, uuid) from public, anon, authenticated;
grant execute on function public.nearby_hazards(double precision, double precision, text, double precision, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Votes: one per device per hazard per 24 h (spec 12)
-- ---------------------------------------------------------------------------

create or replace function public.apply_vote(
  p_device_id uuid,
  p_hazard_id bigint,
  p_vote text,
  p_reason text,
  p_fixed_votes_to_archive integer,
  p_not_pothole_votes_to_dismiss integer
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  hazard_id_value bigint;
  current_status text;
  vote_count integer;
  zone_reason text;
  zone_geom extensions.geography;
begin
  if exists (select 1 from public.devices where id = p_device_id and blocked) then
    raise exception 'device blocked';
  end if;
  hazard_id_value := public.resolve_hazard_id(p_hazard_id);
  -- The row lock also makes two votes from one device wait for each other.
  select status, geom into current_status, zone_geom
  from public.hazards where id = hazard_id_value for update;
  if current_status is null then raise exception 'hazard not found'; end if;
  if current_status not in ('confirmed', 'possibly_fixed')
    and not (current_status = 'candidate' and exists (
      select 1 from public.events where hazard_id = hazard_id_value and device_id = p_device_id
    )) then
    raise exception 'hazard is not votable';
  end if;
  if exists (
    select 1 from public.votes
    where hazard_id = hazard_id_value and device_id = p_device_id
      and created_at > now() - interval '24 hours'
  ) then
    raise exception 'already voted';
  end if;
  insert into public.votes (hazard_id, device_id, vote, reason)
  values (hazard_id_value, p_device_id, p_vote, p_reason);

  if p_vote = 'still_there' and current_status = 'possibly_fixed' then
    update public.hazards set status = 'confirmed', status_changed_at = now(), status_note = 'still_there_vote'
    where id = hazard_id_value;
    delete from public.passes where hazard_id = hazard_id_value;
  elsif p_vote = 'fixed' then
    -- Fixed and Not a pothole need 3 devices, each at least 24 hours old (issues #72, #75).
    select count(distinct v.device_id) into vote_count
    from public.votes v join public.devices d on d.id = v.device_id
    where v.hazard_id = hazard_id_value and v.vote = 'fixed'
      and d.created_at <= now() - interval '24 hours';
    if vote_count >= p_fixed_votes_to_archive then
      update public.hazards set status = 'archived', status_changed_at = now(), status_note = 'fixed_vote'
      where id = hazard_id_value;
    end if;
  elsif p_vote = 'not_pothole' then
    select count(distinct v.device_id) into vote_count
    from public.votes v join public.devices d on d.id = v.device_id
    where v.hazard_id = hazard_id_value and v.vote = 'not_pothole'
      and d.created_at <= now() - interval '24 hours';
    if vote_count >= p_not_pothole_votes_to_dismiss then
      update public.hazards set status = 'dismissed', status_changed_at = now(), status_note = 'community_vote'
      where id = hazard_id_value;
      zone_reason := case when p_reason in ('speed bump', 'rail crossing', 'manhole or drain')
        then p_reason else 'other' end;
      insert into public.feature_zones (geom, reason, hazard_id, created_by)
      values (zone_geom, zone_reason, hazard_id_value, 'votes');
    end if;
  end if;
  return jsonb_build_object(
    'hazardId', hazard_id_value,
    'status', (select status from public.hazards where id = hazard_id_value)
  );
end;
$$;
revoke all on function public.apply_vote(uuid, bigint, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.apply_vote(uuid, bigint, text, text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- My data: export and delete (spec 16.5, 30.7)
-- ---------------------------------------------------------------------------

create or replace function public.device_data_export(p_device_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object(
    'deviceId', p_device_id,
    'exportedAt', now(),
    'device', (select jsonb_build_object('createdAt', d.created_at, 'blocked', d.blocked,
      'isModerator', d.is_moderator) from public.devices d where d.id = p_device_id),
    'settings', (select jsonb_build_object('vehicleType', s.vehicle_type, 'settings', s.settings,
      'ageConfirmedAt', s.age_confirmed_at, 'updatedAt', s.updated_at)
      from public.user_settings s where s.user_id = p_device_id),
    'trips', coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'startedAt', t.started_at, 'vehicle', t.vehicle, 'vehicleType', t.vehicle_type,
      'imuActive', t.imu_active, 'cameraActive', t.camera_active,
      'mountShifts', t.mount_shifts, 'pausedS', t.paused_s) order by t.started_at, t.id)
      from public.trips t where t.device_id = p_device_id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
      'clientId', e.client_id, 'tripId', e.trip_id, 'kind', e.kind, 'category', e.category,
      'recordedAt', e.recorded_at, 'receivedAt', e.received_at,
      'lat', st_y(e.geom::geometry), 'lon', st_x(e.geom::geometry),
      'accuracyM', e.accuracy_m, 'lowAccuracy', e.low_accuracy, 'projected', e.projected,
      'heading', e.heading, 'speedKmh', e.speed_kmh, 'peakG', e.peak_g, 'troughG', e.trough_g,
      'p2pG', e.p2p_g, 'durationS', e.duration_s, 'gyroPeakDps', e.gyro_peak_dps,
      'shape', e.shape, 'severityScore', e.severity_score, 'imuWindow', to_jsonb(e.imu_window),
      'modelClass', e.model_class, 'modelConf', e.model_conf, 'lane', e.lane, 'notes', e.notes,
      'photoPath', e.photo_path, 'hazardId', e.hazard_id, 'outcome', e.outcome) order by e.id)
      from public.events e where e.device_id = p_device_id), '[]'::jsonb),
    'passes', coalesce((select jsonb_agg(jsonb_build_object(
      'hazardId', p.hazard_id, 'tripId', p.trip_id, 'passedAt', p.passed_at, 'hit', p.hit,
      'imuActive', p.imu_active, 'cameraActive', p.camera_active) order by p.passed_at)
      from public.passes p where p.device_id = p_device_id), '[]'::jsonb),
    'votes', coalesce((select jsonb_agg(jsonb_build_object(
      'hazardId', v.hazard_id, 'vote', v.vote, 'reason', v.reason, 'createdAt', v.created_at)
      order by v.created_at) from public.votes v where v.device_id = p_device_id), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(jsonb_build_object(
      'reportId', r.report_code, 'clientId', r.client_id, 'category', r.category,
      'lat', st_y(r.geom::geometry), 'lon', st_x(r.geom::geometry),
      'approxLocation', r.approx_location, 'notes', r.notes, 'photoPath', r.photo_path,
      'sameAsHazardId', r.same_as_hazard_id, 'recurrenceOf', r.recurrence_of,
      'hazardId', r.hazard_id, 'createdAt', r.created_at) order by r.created_at)
      from public.reports r where r.device_id = p_device_id), '[]'::jsonb)
  );
$$;
revoke all on function public.device_data_export(uuid) from public, anon, authenticated;
grant execute on function public.device_data_export(uuid) to service_role;

-- Returns counts plus the hazards that must be rescored afterwards.
create or replace function public.delete_device_data(p_device_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  affected_hazards bigint[];
  remaining_hazards bigint[];
  event_count integer;
  pass_count integer;
  vote_count integer;
  report_count integer;
  trip_count integer;
  settings_count integer;
  segment_count integer;
  hazard_id_value bigint;
begin
  select coalesce(array_agg(distinct hazard_id), array[]::bigint[]) into affected_hazards
  from (
    select hazard_id from public.events where device_id = p_device_id and hazard_id is not null
    union select hazard_id from public.reports where device_id = p_device_id and hazard_id is not null
    union select hazard_id from public.passes where device_id = p_device_id
    union select hazard_id from public.votes where device_id = p_device_id
  ) touched;
  delete from public.events where device_id = p_device_id;
  get diagnostics event_count = row_count;
  delete from public.passes where device_id = p_device_id;
  get diagnostics pass_count = row_count;
  delete from public.votes where device_id = p_device_id;
  get diagnostics vote_count = row_count;
  delete from public.reports where device_id = p_device_id;
  get diagnostics report_count = row_count;
  delete from public.trips where device_id = p_device_id;
  get diagnostics trip_count = row_count;
  delete from public.user_settings where user_id = p_device_id;
  get diagnostics settings_count = row_count;
  delete from public.road_segment_reports where device_id = p_device_id;
  get diagnostics segment_count = row_count;
  delete from public.rate_limit_events where device_id = p_device_id;
  remaining_hazards := array[]::bigint[];
  foreach hazard_id_value in array affected_hazards loop
    if public.recompute_hazard(hazard_id_value) then
      remaining_hazards := array_append(remaining_hazards, hazard_id_value);
    end if;
  end loop;
  return jsonb_build_object(
    'events', event_count, 'passes', pass_count, 'votes', vote_count,
    'reports', report_count, 'trips', trip_count, 'settings', settings_count,
    'roadSegments', segment_count,
    'hazardsRecomputed', coalesce(array_length(affected_hazards, 1), 0),
    'hazardIds', to_jsonb(remaining_hazards)
  );
end;
$$;
revoke all on function public.delete_device_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_device_data(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Moderator actions (spec 13.12). Each one checks is_moderator itself, as well as
-- the edge function, so a mistake in one place cannot open the door.
-- ---------------------------------------------------------------------------

create or replace function public.require_moderator(p_device_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.devices where id = p_device_id and is_moderator and not blocked) then
    raise exception 'moderator access required';
  end if;
end;
$$;
revoke all on function public.require_moderator(uuid) from public, anon, authenticated;
grant execute on function public.require_moderator(uuid) to service_role;

-- Hide: off the map and out of the default export, but no feature zone, so new
-- hits at the spot still start a new hazard.
create or replace function public.moderator_hide_hazard(p_moderator_id uuid, p_hazard_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  updated_id bigint;
begin
  perform public.require_moderator(p_moderator_id);
  update public.hazards set status = 'dismissed', status_changed_at = now(), status_note = 'moderator_hidden'
  where id = public.resolve_hazard_id(p_hazard_id) and status in ('candidate', 'confirmed', 'possibly_fixed')
  returning id into updated_id;
  if updated_id is null then raise exception 'hazard not found or not live'; end if;
  return jsonb_build_object('hazardId', updated_id, 'status', 'dismissed');
end;
$$;
revoke all on function public.moderator_hide_hazard(uuid, bigint) from public, anon, authenticated;
grant execute on function public.moderator_hide_hazard(uuid, bigint) to service_role;

-- Reopen: undo a wrong dismissal, hide or archive. The hazard goes back to
-- candidate, any zone made from it is removed, and the edge function rescores it
-- (which confirms it again if the evidence still passes the gates).
create or replace function public.moderator_reopen_hazard(p_moderator_id uuid, p_hazard_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  updated_id bigint;
  zones_removed integer;
begin
  perform public.require_moderator(p_moderator_id);
  update public.hazards set status = 'candidate', status_changed_at = now(), status_note = 'moderator_reopened',
    last_seen = greatest(last_seen, now() - interval '29 days')
  where id = public.resolve_hazard_id(p_hazard_id) and status in ('dismissed', 'archived', 'expired')
  returning id into updated_id;
  if updated_id is null then raise exception 'hazard not found or not closed'; end if;
  delete from public.feature_zones where hazard_id = updated_id;
  get diagnostics zones_removed = row_count;
  return jsonb_build_object('hazardId', updated_id, 'status', 'candidate', 'zonesRemoved', zones_removed);
end;
$$;
revoke all on function public.moderator_reopen_hazard(uuid, bigint) from public, anon, authenticated;
grant execute on function public.moderator_reopen_hazard(uuid, bigint) to service_role;

-- Merge two hazards the automatic twin rule missed (for example 20 m apart).
create or replace function public.moderator_merge_hazards(p_moderator_id uuid, p_kept bigint, p_gone bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  kept_id bigint := public.resolve_hazard_id(p_kept);
  gone_id bigint := public.resolve_hazard_id(p_gone);
begin
  perform public.require_moderator(p_moderator_id);
  if kept_id is null or gone_id is null then raise exception 'hazard not found'; end if;
  if kept_id = gone_id then raise exception 'hazards are already one'; end if;
  if (select category from public.hazards where id = kept_id)
     is distinct from (select category from public.hazards where id = gone_id) then
    raise exception 'hazards have different categories';
  end if;
  perform public.merge_hazard_pair(kept_id, gone_id);
  return jsonb_build_object('kept', kept_id, 'gone', gone_id);
end;
$$;
revoke all on function public.moderator_merge_hazards(uuid, bigint, bigint) from public, anon, authenticated;
grant execute on function public.moderator_merge_hazards(uuid, bigint, bigint) to service_role;

-- ---------------------------------------------------------------------------
-- Reading hazards: now with the agreed lane
-- ---------------------------------------------------------------------------

create or replace function public.list_hazards(
  p_west double precision default null,
  p_south double precision default null,
  p_east double precision default null,
  p_north double precision default null,
  p_category text default null,
  p_status text default null,
  p_since date default null,
  p_device_id uuid default null,
  p_limit integer default 1000,
  p_severity text default null
) returns jsonb
language sql
security definer
set search_path = public, extensions, pg_temp
as $$
  select coalesce(jsonb_agg(result.item order by result.last_seen desc, result.id desc), '[]'::jsonb)
  from (
    select h.id, h.last_seen, jsonb_build_object(
      'id', h.id,
      'category', h.category,
      'status', h.status,
      'severity', h.severity,
      'severityScore', h.severity_score,
      'lat', st_y(h.geom::geometry),
      'lon', st_x(h.geom::geometry),
      'heading', h.heading,
      'trips', h.trips,
      'devices', h.devices,
      'firstSeen', to_char(h.first_seen at time zone 'UTC', 'YYYY-MM-DD'),
      'lastSeen', to_char(h.last_seen at time zone 'UTC', 'YYYY-MM-DD'),
      'confirmedAt', case when h.confirmed_at is null then null
        else to_char(h.confirmed_at at time zone 'UTC', 'YYYY-MM-DD') end,
      'aiVerified', h.ai_verified,
      'lane', h.lane,
      'mine', h.status = 'candidate' and exists (
        select 1 from public.events e
        where e.hazard_id = h.id and e.device_id = p_device_id
      )
    ) as item
    from public.hazards h
    where (
      p_status = 'all'
      or h.status in ('confirmed', 'possibly_fixed')
      or (
        h.status = 'candidate'
        and p_device_id is not null
        and exists (
          select 1 from public.events e
          where e.hazard_id = h.id and e.device_id = p_device_id
        )
      )
    )
      and (p_status is null or p_status = 'public'
        and h.status in ('confirmed', 'possibly_fixed')
        or p_status = 'all'
        or h.status = p_status)
      and (p_category is null or h.category = p_category)
      and (p_severity is null or h.severity = p_severity)
      and (p_since is null or h.last_seen::date >= p_since)
      and (
        p_west is null or (
          st_y(h.geom::geometry) between p_south and p_north
          and (
            (p_east >= p_west and st_x(h.geom::geometry) between p_west and p_east)
            or (p_east < p_west and (st_x(h.geom::geometry) >= p_west or st_x(h.geom::geometry) <= p_east))
          )
        )
      )
    order by h.last_seen desc, h.id desc
    limit greatest(1, least(p_limit, 1000))
  ) result;
$$;

create or replace function public.hazard_details(p_hazard_id bigint, p_device_id uuid default null)
returns jsonb
language sql
security definer
set search_path = public, extensions, pg_temp
as $$
  select case when h.id is null then null else jsonb_build_object(
    'id', h.id,
    'category', h.category,
    'status', h.status,
    'severity', h.severity,
    'severityScore', h.severity_score,
    'lat', st_y(h.geom::geometry),
    'lon', st_x(h.geom::geometry),
    'heading', h.heading,
    'trips', h.trips,
    'devices', h.devices,
    'firstSeen', to_char(h.first_seen at time zone 'UTC', 'YYYY-MM-DD'),
    'lastSeen', to_char(h.last_seen at time zone 'UTC', 'YYYY-MM-DD'),
    'confirmedAt', case when h.confirmed_at is null then null
      else to_char(h.confirmed_at at time zone 'UTC', 'YYYY-MM-DD') end,
    'aiVerified', h.ai_verified,
    'lane', h.lane,
    'mine', h.status = 'candidate' and exists (
      select 1 from public.events e where e.hazard_id = h.id and e.device_id = p_device_id
    ),
    'score', h.score,
    'scoreParts', h.score_parts,
    'photoPath', (
      select e.photo_path from public.events e
      join public.devices d on d.id = e.device_id and not d.blocked
      where e.hazard_id = h.id and e.photo_path is not null
      order by e.recorded_at desc limit 1
    ),
    'merges', coalesce((
      select jsonb_agg(jsonb_build_object('gone', hm.gone, 'mergedAt', hm.merged_at))
      from public.hazard_merges hm where hm.kept = h.id
    ), '[]'::jsonb)
  ) end
  from public.hazards h
  where h.id = public.resolve_hazard_id(p_hazard_id)
    and (
      h.status in ('confirmed', 'possibly_fixed')
      or (
        h.status = 'candidate'
        and p_device_id is not null
        and exists (select 1 from public.events e where e.hazard_id = h.id and e.device_id = p_device_id)
      )
    );
$$;
