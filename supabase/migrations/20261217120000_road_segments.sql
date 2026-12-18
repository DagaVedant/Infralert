-- Road smoothness by coarse map cell (about 1.1 km by 0.8 km at mid latitudes).
-- A phone sends one row per cell per trip: distance, hazard count and hard-hit
-- count. No positions, times, order or motion samples are stored here.

create table public.road_segment_reports (
  device_id uuid not null references public.devices(id) on delete cascade,
  trip_id text not null check (trip_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  lat_idx integer not null check (lat_idx between -9000 and 9000),
  lon_idx integer not null check (lon_idx between -18000 and 18000),
  distance_m integer not null check (distance_m between 0 and 1000000),
  hazards integer not null check (hazards between 0 and 1000),
  hard_hits integer not null check (hard_hits between 0 and hazards),
  updated_at timestamptz not null default now(),
  primary key (device_id, trip_id, lat_idx, lon_idx)
);

create index road_segment_reports_cell_idx on public.road_segment_reports (lat_idx, lon_idx, updated_at);

alter table public.road_segment_reports enable row level security;
revoke all on public.road_segment_reports from public, anon, authenticated;

-- Replaces every cell row for one trip from one device, so a repeat upload does not double count.
create or replace function public.submit_road_segments(
  p_device_id uuid,
  p_trip_id text,
  p_cells jsonb
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  written integer;
begin
  if p_trip_id !~ '^[A-Za-z0-9_-]{1,64}$' then
    raise exception 'invalid trip id';
  end if;
  if jsonb_typeof(p_cells) <> 'array' or jsonb_array_length(p_cells) < 1 or jsonb_array_length(p_cells) > 500 then
    raise exception 'invalid cells';
  end if;
  delete from public.road_segment_reports
  where device_id = p_device_id and trip_id = p_trip_id;
  insert into public.road_segment_reports (
    device_id, trip_id, lat_idx, lon_idx, distance_m, hazards, hard_hits
  )
  select
    p_device_id,
    p_trip_id,
    (cell->>'latIdx')::integer,
    (cell->>'lonIdx')::integer,
    (cell->>'distanceM')::integer,
    (cell->>'hazards')::integer,
    (cell->>'hardHits')::integer
  from jsonb_array_elements(p_cells) as cell;
  get diagnostics written = row_count;
  return written;
end;
$$;

revoke all on function public.submit_road_segments(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.submit_road_segments(uuid, text, jsonb) to service_role;

-- Totals per cell for a map window. Only cells with at least two devices in the last 90 days are returned,
-- so a single phone's presence is never shown on its own.
create or replace function public.road_segment_totals(
  p_min_lat_idx integer,
  p_max_lat_idx integer,
  p_min_lon_idx integer,
  p_max_lon_idx integer
) returns table (
  lat_idx integer,
  lon_idx integer,
  devices integer,
  distance_m bigint,
  hazards bigint,
  hard_hits bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if p_min_lat_idx > p_max_lat_idx or p_min_lon_idx > p_max_lon_idx
    or p_max_lat_idx - p_min_lat_idx > 300 or p_max_lon_idx - p_min_lon_idx > 300 then
    raise exception 'invalid map window';
  end if;
  return query
  select
    r.lat_idx,
    r.lon_idx,
    count(distinct r.device_id)::integer,
    sum(r.distance_m)::bigint,
    sum(r.hazards)::bigint,
    sum(r.hard_hits)::bigint
  from public.road_segment_reports r
  where r.lat_idx between p_min_lat_idx and p_max_lat_idx
    and r.lon_idx between p_min_lon_idx and p_max_lon_idx
    and r.updated_at >= now() - interval '90 days'
  group by r.lat_idx, r.lon_idx
  having count(distinct r.device_id) >= 2
  order by r.lat_idx, r.lon_idx
  limit 2000;
end;
$$;

revoke all on function public.road_segment_totals(integer, integer, integer, integer) from public;
grant execute on function public.road_segment_totals(integer, integer, integer, integer) to anon, authenticated, service_role;

-- Delete my data also removes this device's road cell rows. Same body as the earlier version plus one delete.
create or replace function public.delete_device_data(p_device_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  affected_hazards bigint[];
  event_count integer;
  pass_count integer;
  vote_count integer;
  report_count integer;
  trip_count integer;
  segment_count integer;
  hazard_id_value bigint;
begin
  select array_agg(distinct hazard_id) into affected_hazards
  from (
    select hazard_id from public.events where device_id = p_device_id and hazard_id is not null
    union
    select hazard_id from public.reports where device_id = p_device_id and hazard_id is not null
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
  delete from public.road_segment_reports where device_id = p_device_id;
  get diagnostics segment_count = row_count;
  foreach hazard_id_value in array coalesce(affected_hazards, array[]::bigint[]) loop
    perform public.recompute_hazard(hazard_id_value);
  end loop;
  delete from public.rate_limit_events where device_id = p_device_id;
  return jsonb_build_object(
    'events', event_count, 'passes', pass_count, 'votes', vote_count,
    'reports', report_count, 'trips', trip_count, 'roadSegments', segment_count,
    'hazardsRecomputed', coalesce(array_length(affected_hazards, 1), 0)
  );
end;
$$;
revoke all on function public.delete_device_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_device_data(uuid) to service_role;
