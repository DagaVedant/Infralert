create extension if not exists postgis with schema extensions;
create extension if not exists pg_cron;

create table public.devices (
  id uuid primary key references auth.users(id) on delete cascade,
  is_simulated boolean not null default false,
  is_moderator boolean not null default false,
  blocked boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.trips (
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  device_id uuid not null references public.devices(id) on delete cascade,
  started_at timestamptz not null,
  vehicle text not null check (vehicle in ('car', 'bike', 'walk', 'bench')),
  imu_active boolean not null,
  camera_active boolean not null,
  mount_shifts int not null default 0 check (mount_shifts >= 0),
  paused_s int not null default 0 check (paused_s >= 0),
  primary key (device_id, id)
);

create table public.hazards (
  id bigserial primary key,
  category text not null check (category in ('pothole', 'crack', 'debris', 'signal', 'animal', 'other')),
  geom extensions.geography(point) not null,
  heading real check (heading is null or heading between 0 and 360),
  status text not null default 'candidate' check (status in
    ('candidate', 'confirmed', 'possibly_fixed', 'archived', 'expired', 'dismissed')),
  score real not null default 0 check (score between 0 and 1),
  score_parts jsonb not null default '{}'::jsonb,
  severity text check (severity in ('low', 'medium', 'high')),
  severity_score real check (severity_score is null or severity_score between 0 and 100),
  trips int not null default 0 check (trips >= 0),
  devices int not null default 0 check (devices >= 0),
  hits int not null default 0 check (hits >= 0),
  first_seen timestamptz not null,
  last_seen timestamptz not null,
  confirmed_at timestamptz,
  status_changed_at timestamptz not null default now(),
  status_note text,
  ai_verified boolean not null default false
);
create index hazards_geom_gix on public.hazards using gist (geom);
create index hazards_status_last_seen_idx on public.hazards (status, last_seen);
create index hazards_category_status_idx on public.hazards (category, status);

create table public.events (
  id bigserial primary key,
  client_id uuid not null,
  device_id uuid not null references public.devices(id) on delete cascade,
  trip_id text not null,
  kind text not null check (kind in ('paired', 'camera', 'imu', 'manual')),
  category text not null check (category in ('pothole', 'crack', 'debris', 'signal', 'animal', 'other')),
  recorded_at timestamptz not null,
  geom extensions.geography(point) not null,
  accuracy_m real check (accuracy_m is null or accuracy_m >= 0),
  low_accuracy boolean not null default false,
  projected boolean not null default false,
  heading real check (heading is null or heading between 0 and 360),
  speed_kmh real check (speed_kmh is null or speed_kmh between 0 and 200),
  peak_g real check (peak_g is null or peak_g between -16 and 16),
  trough_g real check (trough_g is null or trough_g between -16 and 16),
  p2p_g real check (p2p_g is null or p2p_g between 0 and 32),
  duration_s real check (duration_s is null or duration_s between 0 and 10),
  gyro_peak_dps real check (gyro_peak_dps is null or gyro_peak_dps between 0 and 4000),
  shape text check (shape in ('pothole', 'bump', 'spike')),
  severity_score real check (severity_score is null or severity_score between 0 and 100),
  imu_window real[],
  model_class text check (model_class in ('pothole', 'crack')),
  model_conf real check (model_conf is null or model_conf between 0 and 1),
  photo_path text,
  notes text check (notes is null or length(notes) <= 500),
  hazard_id bigint references public.hazards(id),
  outcome text not null check (outcome in ('clustered', 'bump_logged', 'feature_zone', 'rejected_blocked')),
  received_at timestamptz not null default now(),
  unique (device_id, client_id),
  foreign key (device_id, trip_id) references public.trips(device_id, id) on delete cascade
);
create index events_hazard_id_idx on public.events (hazard_id);
create index events_geom_gix on public.events using gist (geom);
create index events_device_received_idx on public.events (device_id, received_at);
create index events_recorded_at_idx on public.events (recorded_at);

create table public.passes (
  hazard_id bigint not null references public.hazards(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  trip_id text not null,
  passed_at timestamptz not null,
  hit boolean not null,
  imu_active boolean not null,
  camera_active boolean not null,
  primary key (hazard_id, device_id, trip_id),
  foreign key (device_id, trip_id) references public.trips(device_id, id) on delete cascade
);

create table public.feature_zones (
  id bigserial primary key,
  geom extensions.geography(point) not null,
  reason text not null check (reason in ('auto_bump', 'speed bump', 'rail crossing', 'manhole or drain', 'other')),
  hazard_id bigint references public.hazards(id) on delete set null,
  under_review boolean not null default false,
  created_by text not null check (created_by in ('auto', 'votes', 'moderator')),
  created_at timestamptz not null default now()
);
create index feature_zones_geom_gix on public.feature_zones using gist (geom);

create table public.votes (
  id bigserial primary key,
  hazard_id bigint not null references public.hazards(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  vote text not null check (vote in ('still_there', 'fixed', 'not_pothole')),
  reason text check (reason is null or length(reason) <= 500),
  created_at timestamptz not null default now()
);
create unique index votes_one_per_day on public.votes
  (hazard_id, device_id, vote, (date_trunc('day', created_at at time zone 'UTC')));

create table public.hazard_merges (
  kept bigint not null,
  gone bigint not null,
  merged_at timestamptz not null default now(),
  primary key (kept, gone)
);

create table public.reports (
  id bigserial primary key,
  report_code text not null unique,
  client_id uuid not null,
  device_id uuid not null references public.devices(id) on delete cascade,
  category text not null check (category in ('pothole', 'crack', 'debris', 'signal', 'animal', 'other')),
  geom extensions.geography(point) not null,
  approx_location boolean not null,
  notes text check (notes is null or length(notes) <= 500),
  photo_path text,
  same_as_hazard_id bigint references public.hazards(id) on delete set null,
  recurrence_of bigint references public.hazards(id) on delete set null,
  hazard_id bigint references public.hazards(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (device_id, client_id)
);
create index reports_geom_gix on public.reports using gist (geom);

create table public.rate_limit_events (
  id bigserial primary key,
  device_id uuid not null references public.devices(id) on delete cascade,
  action text not null check (action in ('events', 'passes', 'reports', 'votes')),
  created_at timestamptz not null default now()
);
create index rate_limit_events_window_idx on public.rate_limit_events (device_id, action, created_at);

alter table public.devices enable row level security;
alter table public.trips enable row level security;
alter table public.hazards enable row level security;
alter table public.events enable row level security;
alter table public.passes enable row level security;
alter table public.feature_zones enable row level security;
alter table public.votes enable row level security;
alter table public.hazard_merges enable row level security;
alter table public.reports enable row level security;
alter table public.rate_limit_events enable row level security;

create policy "devices_read_self" on public.devices
  for select to authenticated using (id = (select auth.uid()));
create policy "trips_read_self" on public.trips
  for select to authenticated using (device_id = (select auth.uid()));
create policy "events_read_self" on public.events
  for select to authenticated using (device_id = (select auth.uid()));
create policy "passes_read_self" on public.passes
  for select to authenticated using (device_id = (select auth.uid()));
create policy "votes_read_self" on public.votes
  for select to authenticated using (device_id = (select auth.uid()));
create policy "reports_read_self" on public.reports
  for select to authenticated using (device_id = (select auth.uid()));
create policy "hazards_read_public_or_own_candidate" on public.hazards
  for select to anon, authenticated using (
    status in ('confirmed', 'possibly_fixed')
    or (
      status = 'candidate'
      and exists (
        select 1 from public.events e
        where e.hazard_id = hazards.id and e.device_id = (select auth.uid())
      )
    )
  );
create policy "feature_zones_read_all" on public.feature_zones
  for select to anon, authenticated using (true);
create policy "hazard_merges_read_all" on public.hazard_merges
  for select to anon, authenticated using (true);

revoke all on public.devices, public.trips, public.hazards, public.events,
  public.passes, public.feature_zones, public.votes, public.hazard_merges,
  public.reports, public.rate_limit_events from anon, authenticated;
grant select on public.devices, public.trips, public.events, public.passes,
  public.votes, public.reports to authenticated;
grant select on public.events to anon;
grant select on public.hazards, public.feature_zones, public.hazard_merges to anon, authenticated;
grant usage, select on all sequences in schema public to service_role;
grant all on all tables in schema public to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 409600, array['image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 409600,
  allowed_mime_types = array['image/jpeg', 'image/webp'];

revoke all on public.rate_limit_events from public, anon, authenticated;
revoke all on public.reports from anon;

create or replace function public.consume_rate_limit(
  p_device_id uuid,
  p_action text,
  p_limit integer,
  p_window_seconds integer,
  p_amount integer default 1
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  request_count integer;
begin
  if p_limit <= 0 or p_window_seconds <= 0 or p_amount <= 0 then
    raise exception 'invalid rate limit parameters';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_device_id::text || ':' || p_action, 0));
  select count(*) into request_count
  from public.rate_limit_events
  where device_id = p_device_id
    and action = p_action
    and created_at >= now() - make_interval(secs => p_window_seconds);
  if request_count + p_amount > p_limit then
    return false;
  end if;
  insert into public.rate_limit_events (device_id, action)
  select p_device_id, p_action from generate_series(1, p_amount);
  return true;
end;
$$;
revoke all on function public.consume_rate_limit(uuid, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(uuid, text, integer, integer, integer) to service_role;

create or replace function public.recompute_hazard(p_hazard_id bigint)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  hazard_category text;
  weighted_count integer;
  device_count integer;
  hit_count integer;
  center_lon double precision;
  center_lat double precision;
  heading_value double precision;
  latest_hit timestamptz;
  earliest_hit timestamptz;
  confidence_value real;
  trip_weight double precision;
  shape_value double precision;
  recency_value double precision;
  score_value double precision;
begin
  select category into hazard_category from public.hazards where id = p_hazard_id;
  if not found then return; end if;

  select
    sum(st_x(geom::geometry) * weight) / nullif(sum(weight), 0),
    sum(st_y(geom::geometry) * weight) / nullif(sum(weight), 0),
    degrees(atan2(avg(sin(radians(heading))), avg(cos(radians(heading))))),
    min(recorded_at),
    max(recorded_at),
    count(*),
    max(model_conf)
  into center_lon, center_lat, heading_value, earliest_hit, latest_hit, hit_count, confidence_value
  from (
    select e.*,
      case when e.kind in ('paired', 'imu') then 2.0 else 1.0 end as weight
    from public.events e where e.hazard_id = p_hazard_id
  ) source;

  with qualifying as (
    select e.device_id, e.trip_id,
      bool_or(e.kind in ('camera', 'manual') or e.low_accuracy or d.created_at > now() - interval '24 hours') as half_weight
    from public.events e
    join public.devices d on d.id = e.device_id
    where e.hazard_id = p_hazard_id
      and e.recorded_at >= now() - interval '30 days'
      and not d.blocked
      and (
        (hazard_category = 'pothole' and (e.kind = 'paired' or (e.kind = 'imu' and e.shape = 'pothole')))
        or (hazard_category = 'crack' and e.kind = 'camera' and e.model_class = 'crack' and e.model_conf >= 0.4)
        or (e.kind = 'manual')
      )
    group by e.device_id, e.trip_id
  )
  select count(*), count(distinct device_id), coalesce(sum(case when half_weight then 0.5 else 1 end), 0)
  into weighted_count, device_count, trip_weight
  from qualifying;

  select coalesce(avg((e.shape = 'pothole')::int), 0)
  into shape_value
  from public.events e
  where e.hazard_id = p_hazard_id and e.kind in ('paired', 'imu');

  recency_value := case
    when latest_hit >= now() - interval '7 days' then 1
    when latest_hit <= now() - interval '30 days' then 0
    when latest_hit is null then 0
    else extract(epoch from (latest_hit - (now() - interval '30 days'))) /
      extract(epoch from interval '23 days')
  end;
  score_value := 0.4 * coalesce(confidence_value, 0)
    + 0.25 * (1 - exp(-0.5 * greatest(0, trip_weight - 1)))
    + 0.25 * coalesce(shape_value, 0)
    + 0.1 * coalesce(recency_value, 0);

  update public.hazards h set
    geom = case when center_lon is null or center_lat is null then h.geom
      else st_setsrid(st_makepoint(center_lon, center_lat), 4326)::extensions.geography end,
    heading = heading_value,
    trips = weighted_count,
    devices = device_count,
    hits = hit_count,
    first_seen = coalesce(earliest_hit, h.first_seen),
    last_seen = coalesce(latest_hit, h.last_seen),
    severity_score = (
      select avg(e.severity_score) from public.events e
      where e.hazard_id = p_hazard_id and e.shape = 'pothole' and e.severity_score is not null
    ),
    score = least(1, greatest(0, score_value)),
    score_parts = jsonb_build_object(
      'model', coalesce(confidence_value, 0),
      'crowd', 1 - exp(-0.5 * greatest(0, trip_weight - 1)),
      'shape', coalesce(shape_value, 0),
      'recency', coalesce(recency_value, 0)
    ),
    ai_verified = exists (
      select 1 from public.events e
      where e.hazard_id = p_hazard_id and e.model_class = hazard_category and e.model_conf >= 0.4
    )
  where h.id = p_hazard_id;
end;
$$;
revoke all on function public.recompute_hazard(bigint) from public, anon, authenticated;
grant execute on function public.recompute_hazard(bigint) to service_role;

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
  event_id bigint;
  target_hazard bigint;
  hazard_value bigint;
  twin_value bigint;
  kept_value bigint;
  gone_value bigint;
  hazard_category_value text;
  clean_pass_count integer;
  clean_passes boolean;
  event_outcome text;
  photo_path_value text;
  lock_id bigint;
  duplicate_count integer := 0;
  accepted_count integer := 0;
  clustered_count integer := 0;
  bump_count integer := 0;
  zone_count integer := 0;
  candidate_count integer := 0;
  pass_count integer := 0;
  confirmed_before integer;
  confirmed_after integer;
  merged_count integer := 0;
  result_rows jsonb := '[]'::jsonb;
  photo_rows jsonb := '[]'::jsonb;
  results_value jsonb;
begin
  insert into public.devices (id) values (p_device_id) on conflict (id) do nothing;
  insert into public.trips (id, device_id, started_at, vehicle, imu_active, camera_active, mount_shifts, paused_s)
  values (
    p_trip->>'id', p_device_id, (p_trip->>'startedAt')::timestamptz, p_trip->>'vehicle',
    (p_trip->>'imuActive')::boolean, (p_trip->>'cameraActive')::boolean,
    (p_trip->>'mountShifts')::integer, (p_trip->>'pausedS')::integer
  )
  on conflict (device_id, id) do update set
    started_at = excluded.started_at,
    vehicle = excluded.vehicle,
    imu_active = excluded.imu_active,
    camera_active = excluded.camera_active,
    mount_shifts = excluded.mount_shifts,
    paused_s = excluded.paused_s;

  for lock_id in
    select distinct hashtextextended(p_device_id::text || ':' || event_row.value->>'clientId', 0)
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

  select count(*) into confirmed_before from public.hazards where status = 'confirmed';
  for event_value in select value from jsonb_array_elements(p_events)
  loop
    if exists (
      select 1 from public.events
      where device_id = p_device_id and client_id = (event_value->>'clientId')::uuid
    ) then
      duplicate_count := duplicate_count + 1;
      select photo_path, hazard_id, outcome into photo_path_value, target_hazard, event_outcome
      from public.events
      where device_id = p_device_id and client_id = (event_value->>'clientId')::uuid;
      if photo_path_value is not null then
        photo_rows := photo_rows || jsonb_build_array(jsonb_build_object(
          'clientId', event_value->>'clientId', 'path', photo_path_value
        ));
      end if;
      result_rows := result_rows || jsonb_build_array(jsonb_build_object(
        'clientId', event_value->>'clientId', 'hazardId', target_hazard, 'outcome', event_outcome
      ));
      continue;
    end if;

    event_geom := st_setsrid(st_makepoint(
      (event_value->>'lon')::double precision,
      (event_value->>'lat')::double precision
    ), 4326)::extensions.geography;
    target_hazard := null;
    if (select blocked from public.devices where id = p_device_id) then
      event_outcome := 'rejected_blocked';
    elsif event_value->>'shape' = 'bump' then
      event_outcome := 'bump_logged';
    elsif exists (
      select 1 from public.feature_zones z
      where st_dwithin(z.geom, event_geom, 15)
    ) then
      event_outcome := 'feature_zone';
    else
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
        values (
          event_value->>'category', event_geom, nullif(event_value->>'heading', '')::real,
          case when jsonb_typeof(event_value->'recordedAt') = 'number'
            then to_timestamp((event_value->>'recordedAt')::double precision / 1000)
            else (event_value->>'recordedAt')::timestamptz end,
          case when jsonb_typeof(event_value->'recordedAt') = 'number'
            then to_timestamp((event_value->>'recordedAt')::double precision / 1000)
            else (event_value->>'recordedAt')::timestamptz end
        ) returning id into target_hazard;
        candidate_count := candidate_count + 1;
      end if;
      event_outcome := 'clustered';
    end if;

    photo_path_value := case when event_outcome = 'clustered'
      and coalesce((event_value->>'hasPhoto')::boolean, false)
      then p_device_id::text || '/' || event_value->>'clientId' else null end;
    insert into public.events (
      client_id, device_id, trip_id, kind, category, recorded_at, geom, accuracy_m,
      low_accuracy, projected, heading, speed_kmh, peak_g, trough_g, p2p_g, duration_s,
      gyro_peak_dps, shape, severity_score, imu_window, model_class, model_conf,
      photo_path, hazard_id, outcome
    ) values (
      (event_value->>'clientId')::uuid, p_device_id, p_trip->>'id', event_value->>'kind',
      event_value->>'category',
      case when jsonb_typeof(event_value->'recordedAt') = 'number'
        then to_timestamp((event_value->>'recordedAt')::double precision / 1000)
        else (event_value->>'recordedAt')::timestamptz end,
      event_geom, nullif(event_value->>'accuracyM', 'null')::real,
      coalesce(nullif(event_value->>'accuracyM', 'null')::real < 25, false),
      coalesce((event_value->>'projected')::boolean, false),
      nullif(event_value->>'heading', 'null')::real,
      nullif(event_value->>'speedKmh', 'null')::real,
      (event_value->>'peakG')::real, (event_value->>'troughG')::real,
      (event_value->>'p2pG')::real, (event_value->>'durationS')::real,
      nullif(event_value->>'gyroPeakDps', 'null')::real,
      event_value->>'shape', (event_value->>'severityScore')::real,
      case when event_value ? 'imuWindow'
        then array(select jsonb_array_elements_text(event_value->'imuWindow')::real) else null end,
      nullif(event_value->>'modelClass', 'null'), nullif(event_value->>'modelConf', 'null')::real,
      photo_path_value, target_hazard, event_outcome
    ) returning id into event_id;
    accepted_count := accepted_count + 1;
    if event_outcome = 'clustered' then clustered_count := clustered_count + 1; end if;
    if event_outcome = 'bump_logged' then bump_count := bump_count + 1; end if;
    if event_outcome = 'feature_zone' then zone_count := zone_count + 1; end if;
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
        'clientId', event_value->>'clientId', 'path', photo_path_value
      ));
    end if;
    result_rows := result_rows || jsonb_build_array(jsonb_build_object(
      'clientId', event_value->>'clientId', 'hazardId', target_hazard, 'outcome', event_outcome
    ));
    if target_hazard is not null then
      perform public.recompute_hazard(target_hazard);
      if exists (
        select 1 from public.hazards h
        where h.id = target_hazard and h.status = 'possibly_fixed'
          and (
            (h.category = 'pothole' and (
              event_value->>'kind' = 'paired'
              or (event_value->>'kind' = 'imu' and event_value->>'shape' = 'pothole')
            ))
            or (h.category = 'crack' and event_value->>'kind' in ('camera', 'paired')
              and event_value->>'modelClass' = 'crack'
              and (event_value->>'modelConf')::real >= 0.4)
          )
      ) then
        update public.hazards set status = 'confirmed', status_changed_at = now(), status_note = null
        where id = target_hazard;
        delete from public.passes where hazard_id = target_hazard;
      end if;
    end if;
  end loop;

  for pass_value in select value from jsonb_array_elements(p_passes)
  loop
    insert into public.passes (hazard_id, device_id, trip_id, passed_at, hit, imu_active, camera_active)
    values (
      (pass_value->>'hazardId')::bigint, p_device_id, p_trip->>'id',
      date_trunc('minute', (pass_value->>'passedAt')::timestamptz),
      (pass_value->>'hit')::boolean, (pass_value->>'imuActive')::boolean,
      (pass_value->>'cameraActive')::boolean
    )
    on conflict (hazard_id, device_id, trip_id) do update set
      passed_at = excluded.passed_at, hit = excluded.hit,
      imu_active = excluded.imu_active, camera_active = excluded.camera_active;
    pass_count := pass_count + 1;
  end loop;

  for hazard_value in
    select distinct e.hazard_id
    from public.events e
    where e.device_id = p_device_id and e.trip_id = p_trip->>'id' and e.hazard_id is not null
  loop
    select category into hazard_category_value from public.hazards where id = hazard_value;
    if found then
      select count(*), coalesce(bool_and(not recent.hit), false)
      into clean_pass_count, clean_passes
      from (
        select p.hit
        from public.passes p
        where p.hazard_id = hazard_value and p.imu_active
          and (hazard_category_value <> 'crack' or p.camera_active)
        order by p.passed_at desc, p.trip_id, p.device_id
        limit 5
      ) recent;
      if clean_pass_count = 5 and clean_passes then
        update public.hazards set status = 'possibly_fixed',
          status_changed_at = now(), status_note = 'clean_passes'
        where id = hazard_value and status = 'confirmed';
      end if;
    end if;

    loop
      twin_value := null;
      select other.id into twin_value
      from public.hazards current_hazard
      join public.hazards other on other.id <> current_hazard.id
        and other.category = current_hazard.category
        and other.status in ('candidate', 'confirmed', 'possibly_fixed')
        and st_dwithin(other.geom, current_hazard.geom, 15)
        and (
          current_hazard.heading is null or other.heading is null
          or least(
            abs(current_hazard.heading - other.heading),
            360 - abs(current_hazard.heading - other.heading)
          ) <= 45
        )
      where current_hazard.id = hazard_value
        and current_hazard.status in ('candidate', 'confirmed', 'possibly_fixed')
      order by other.id
      limit 1;
      if twin_value is null then exit; end if;

      if exists (select 1 from public.hazards where id = hazard_value and status = 'confirmed')
        and not exists (select 1 from public.hazards where id = twin_value and status = 'confirmed') then
        kept_value := hazard_value;
        gone_value := twin_value;
      elsif exists (select 1 from public.hazards where id = twin_value and status = 'confirmed')
        and not exists (select 1 from public.hazards where id = hazard_value and status = 'confirmed') then
        kept_value := twin_value;
        gone_value := hazard_value;
      else
        kept_value := least(hazard_value, twin_value);
        gone_value := greatest(hazard_value, twin_value);
      end if;

      insert into public.hazard_merges (kept, gone) values (kept_value, gone_value)
      on conflict (kept, gone) do nothing;
      update public.events set hazard_id = kept_value where hazard_id = gone_value;
      delete from public.passes old_pass
      where old_pass.hazard_id = gone_value and exists (
        select 1 from public.passes kept_pass
        where kept_pass.hazard_id = kept_value
          and kept_pass.device_id = old_pass.device_id
          and kept_pass.trip_id = old_pass.trip_id
      );
      update public.passes set hazard_id = kept_value where hazard_id = gone_value;
      delete from public.votes old_vote
      where old_vote.hazard_id = gone_value and exists (
        select 1 from public.votes kept_vote
        where kept_vote.hazard_id = kept_value
          and kept_vote.device_id = old_vote.device_id
          and kept_vote.vote = old_vote.vote
          and (kept_vote.created_at at time zone 'UTC')::date = (old_vote.created_at at time zone 'UTC')::date
      );
      update public.votes set hazard_id = kept_value where hazard_id = gone_value;
      delete from public.hazards where id = gone_value;
      perform public.recompute_hazard(kept_value);
      merged_count := merged_count + 1;
      hazard_value := kept_value;
    end loop;
  end loop;

  select count(*) into confirmed_after from public.hazards where status = 'confirmed';
  results_value := jsonb_build_object(
    'accepted', accepted_count,
    'duplicates', duplicate_count,
    'clustered', clustered_count,
    'bumpsLogged', bump_count,
    'inFeatureZone', zone_count,
    'newCandidates', candidate_count,
    'newlyConfirmed', greatest(0, confirmed_after - confirmed_before),
    'merged', merged_count,
    'passes', pass_count,
    'photoUploads', photo_rows,
    'results', result_rows
  );
  return results_value;
end;
$$;
revoke all on function public.ingest_batch(uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_batch(uuid, jsonb, jsonb, jsonb) to service_role;

create or replace function public.housekeeping()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  affected integer := 0;
begin
  update public.hazards set status = 'expired', status_changed_at = now()
  where status = 'candidate' and last_seen < now() - interval '30 days';
  get diagnostics affected = row_count;
  update public.hazards set status = 'archived', status_changed_at = now(), status_note = 'possibly_fixed_expired'
  where status = 'possibly_fixed' and last_seen < now() - interval '14 days';
  return jsonb_build_object('expiredCandidates', affected, 'ranAt', now());
end;
$$;
revoke all on function public.housekeeping() from public, anon, authenticated;
grant execute on function public.housekeeping() to service_role;

create or replace function public.list_hazards(
  p_west double precision default null,
  p_south double precision default null,
  p_east double precision default null,
  p_north double precision default null,
  p_category text default null,
  p_status text default null,
  p_since date default null,
  p_device_id uuid default null,
  p_limit integer default 1000
) returns jsonb
language sql
security definer
set search_path = public, extensions, pg_temp
as $$
  select coalesce(jsonb_agg(result.item order by result.id), '[]'::jsonb)
  from (
    select h.id, jsonb_build_object(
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
    order by h.id
    limit greatest(1, least(p_limit, 1000))
  ) result;
$$;
revoke all on function public.list_hazards(double precision, double precision, double precision, double precision, text, text, date, uuid, integer) from public, anon, authenticated;
grant execute on function public.list_hazards(double precision, double precision, double precision, double precision, text, text, date, uuid, integer) to service_role;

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
    'mine', h.status = 'candidate' and exists (
      select 1 from public.events e where e.hazard_id = h.id and e.device_id = p_device_id
    ),
    'score', h.score,
    'scoreParts', h.score_parts,
    'photoPath', (
      select e.photo_path from public.events e
      where e.hazard_id = h.id and e.photo_path is not null
      order by e.recorded_at desc limit 1
    ),
    'merges', coalesce((
      select jsonb_agg(jsonb_build_object('gone', hm.gone, 'mergedAt', hm.merged_at))
      from public.hazard_merges hm where hm.kept = h.id
    ), '[]'::jsonb)
  ) end
  from public.hazards h
  where h.id = p_hazard_id
    and (
      h.status in ('confirmed', 'possibly_fixed')
      or (
        h.status = 'candidate'
        and p_device_id is not null
        and exists (select 1 from public.events e where e.hazard_id = h.id and e.device_id = p_device_id)
      )
    );
$$;
revoke all on function public.hazard_details(bigint, uuid) from public, anon, authenticated;
grant execute on function public.hazard_details(bigint, uuid) to service_role;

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
  manual_trip text;
  photo_path_value text;
  report_code_value text;
  nearby_value jsonb;
begin
  insert into public.devices (id) values (p_device_id) on conflict (id) do nothing;
  if exists (select 1 from public.devices where id = p_device_id and blocked) then
    raise exception 'device blocked';
  end if;
  if exists (select 1 from public.reports where device_id = p_device_id and client_id = p_client_id) then
    return (
      select jsonb_build_object('reportId', report_code, 'hazardId', hazard_id, 'uploadPath', photo_path, 'nearby', '[]'::jsonb)
      from public.reports where device_id = p_device_id and client_id = p_client_id
    );
  end if;
  point_value := st_setsrid(st_makepoint(p_lon, p_lat), 4326)::extensions.geography;
  perform pg_advisory_xact_lock(hashtextextended(round(p_lat::numeric, 3)::text || ':' || round(p_lon::numeric, 3)::text, 0));
  select h.id into target_hazard
  from public.hazards h
  where h.category = p_category
    and h.status in ('candidate', 'confirmed', 'possibly_fixed')
    and h.last_seen >= now() - make_interval(secs => p_window_seconds)
    and st_dwithin(h.geom, point_value, p_radius_m)
  order by st_distance(h.geom, point_value), h.id
  limit 1;
  if target_hazard is null then
    insert into public.hazards (category, geom, first_seen, last_seen)
    values (p_category, point_value, now(), now())
    returning id into target_hazard;
  end if;

  manual_trip := 'manual-' || replace(p_client_id::text, '-', '');
  insert into public.trips (id, device_id, started_at, vehicle, imu_active, camera_active)
  values (manual_trip, p_device_id, now(), 'walk', false, false)
  on conflict (device_id, id) do nothing;
  photo_path_value := case when p_has_photo then p_device_id::text || '/' || p_client_id::text else null end;
  insert into public.events (
    client_id, device_id, trip_id, kind, category, recorded_at, geom, accuracy_m,
    low_accuracy, projected, notes, photo_path, hazard_id, outcome
  ) values (
    p_client_id, p_device_id, manual_trip, 'manual', p_category, now(), point_value,
    null, true, p_approx_location, p_notes, photo_path_value, target_hazard, 'clustered'
  );
  report_code_value := 'RW-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 4));
  insert into public.reports (
    report_code, client_id, device_id, category, geom, approx_location, notes,
    photo_path, same_as_hazard_id, recurrence_of, hazard_id
  ) values (
    report_code_value, p_client_id, p_device_id, p_category, point_value, p_approx_location,
    p_notes, photo_path_value, p_same_as_hazard_id, p_recurrence_of, target_hazard
  );
  perform public.recompute_hazard(target_hazard);
  if p_category not in ('pothole', 'crack') and (
    select count(distinct device_id) from public.reports
    where hazard_id = target_hazard and created_at >= now() - make_interval(secs => p_window_seconds)
  ) >= p_min_devices then
    update public.hazards set status = 'confirmed', confirmed_at = coalesce(confirmed_at, now()),
      status_changed_at = now(), ai_verified = false
    where id = target_hazard;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', h.id, 'category', h.category, 'status', h.status, 'severity', h.severity,
    'lat', st_y(h.geom::geometry), 'lon', st_x(h.geom::geometry), 'heading', h.heading,
    'trips', h.trips, 'devices', h.devices,
    'firstSeen', to_char(h.first_seen at time zone 'UTC', 'YYYY-MM-DD'),
    'lastSeen', to_char(h.last_seen at time zone 'UTC', 'YYYY-MM-DD'),
    'aiVerified', h.ai_verified, 'mine', h.status = 'candidate'
  )), '[]'::jsonb)
  into nearby_value from public.hazards h
  where h.category = p_category
    and st_dwithin(h.geom, point_value, p_radius_m)
    and h.status in ('confirmed', 'possibly_fixed');
  return jsonb_build_object(
    'reportId', report_code_value,
    'hazardId', target_hazard,
    'uploadPath', photo_path_value,
    'nearby', nearby_value
  );
end;
$$;
revoke all on function public.submit_manual_report(uuid, uuid, text, double precision, double precision, boolean, text, boolean, bigint, bigint, double precision, integer, integer) from public, anon, authenticated;
grant execute on function public.submit_manual_report(uuid, uuid, text, double precision, double precision, boolean, text, boolean, bigint, bigint, double precision, integer, integer) to service_role;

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
  current_status text;
  vote_count integer;
  zone_reason text;
  zone_geom extensions.geography;
begin
  if exists (select 1 from public.devices where id = p_device_id and blocked) then
    raise exception 'device blocked';
  end if;
  select status, geom into current_status, zone_geom
  from public.hazards where id = p_hazard_id for update;
  if current_status is null then raise exception 'hazard not found'; end if;
  if current_status not in ('confirmed', 'possibly_fixed')
    and not (current_status = 'candidate' and exists (
      select 1 from public.events where hazard_id = p_hazard_id and device_id = p_device_id
    )) then
    raise exception 'hazard is not votable';
  end if;
  insert into public.votes (hazard_id, device_id, vote, reason)
  values (p_hazard_id, p_device_id, p_vote, p_reason);

  if p_vote = 'still_there' and current_status = 'possibly_fixed' then
    update public.hazards set status = 'confirmed', status_changed_at = now(), status_note = null
    where id = p_hazard_id;
    delete from public.passes where hazard_id = p_hazard_id;
  elsif p_vote = 'fixed' then
    select count(distinct device_id) into vote_count
    from public.votes where hazard_id = p_hazard_id and vote = 'fixed';
    if current_status = 'possibly_fixed' or vote_count >= p_fixed_votes_to_archive then
      update public.hazards set status = 'archived', status_changed_at = now(), status_note = 'fixed_vote'
      where id = p_hazard_id;
    end if;
  elsif p_vote = 'not_pothole' then
    select count(distinct device_id) into vote_count
    from public.votes where hazard_id = p_hazard_id and vote = 'not_pothole';
    if vote_count >= p_not_pothole_votes_to_dismiss then
      update public.hazards set status = 'dismissed', status_changed_at = now(), status_note = 'community_vote'
      where id = p_hazard_id;
      zone_reason := case when p_reason in ('speed bump', 'rail crossing', 'manhole or drain')
        then p_reason else 'other' end;
      insert into public.feature_zones (geom, reason, hazard_id, created_by)
      values (zone_geom, zone_reason, p_hazard_id, 'votes');
    end if;
  end if;
  return jsonb_build_object(
    'hazardId', p_hazard_id,
    'status', (select status from public.hazards where id = p_hazard_id)
  );
end;
$$;
revoke all on function public.apply_vote(uuid, bigint, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.apply_vote(uuid, bigint, text, text, integer, integer) to service_role;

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
  foreach hazard_id_value in array coalesce(affected_hazards, array[]::bigint[]) loop
    perform public.recompute_hazard(hazard_id_value);
  end loop;
  delete from public.rate_limit_events where device_id = p_device_id;
  return jsonb_build_object(
    'events', event_count, 'passes', pass_count, 'votes', vote_count,
    'reports', report_count, 'trips', trip_count,
    'hazardsRecomputed', coalesce(array_length(affected_hazards, 1), 0)
  );
end;
$$;
revoke all on function public.delete_device_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_device_data(uuid) to service_role;

create or replace function public.dtw_similarity(
  p_first real[],
  p_second real[],
  p_points integer default 64,
  p_band integer default 6,
  p_scale double precision default 8,
  p_flat_stddev double precision default 0.02
) returns double precision
language plpgsql
immutable
strict
as $$
declare
  first_values real[] := array_fill(0::real, array[p_points]);
  second_values real[] := array_fill(0::real, array[p_points]);
  costs double precision[] := array_fill('Infinity'::double precision, array[(p_points + 1) * (p_points + 1)]);
  path_lengths integer[] := array_fill(0, array[(p_points + 1) * (p_points + 1)]);
  first_mean double precision;
  second_mean double precision;
  first_stddev double precision;
  second_stddev double precision;
  source_position double precision;
  low_index integer;
  high_index integer;
  fraction double precision;
  i integer;
  j integer;
  cell_index integer;
  previous_index integer;
  best_cost double precision;
  best_length integer;
  candidate_index integer;
  distance_value double precision;
begin
  if p_points < 2 or p_band < 0 or p_scale <= 0 or
    coalesce(array_length(p_first, 1), 0) = 0 or coalesce(array_length(p_second, 1), 0) = 0 then
    return 0;
  end if;

  for i in 1..p_points loop
    source_position := 1 + (i - 1) * (coalesce(array_length(p_first, 1), 1) - 1)::double precision / (p_points - 1);
    low_index := floor(source_position);
    high_index := least(array_length(p_first, 1), low_index + 1);
    fraction := source_position - low_index;
    first_values[i] := p_first[low_index] * (1 - fraction) + p_first[high_index] * fraction;

    source_position := 1 + (i - 1) * (coalesce(array_length(p_second, 1), 1) - 1)::double precision / (p_points - 1);
    low_index := floor(source_position);
    high_index := least(array_length(p_second, 1), low_index + 1);
    fraction := source_position - low_index;
    second_values[i] := p_second[low_index] * (1 - fraction) + p_second[high_index] * fraction;
  end loop;

  select avg(samples.value), stddev_pop(samples.value)
  into first_mean, first_stddev from unnest(first_values) as samples(value);
  select avg(samples.value), stddev_pop(samples.value)
  into second_mean, second_stddev from unnest(second_values) as samples(value);
  if coalesce(first_stddev, 0) < p_flat_stddev or coalesce(second_stddev, 0) < p_flat_stddev then
    return 0;
  end if;
  for i in 1..p_points loop
    first_values[i] := ((first_values[i] - first_mean) / first_stddev)::real;
    second_values[i] := ((second_values[i] - second_mean) / second_stddev)::real;
  end loop;

  costs[1] := 0;
  for i in 1..p_points loop
    for j in greatest(1, i - p_band)..least(p_points, i + p_band) loop
      cell_index := i * (p_points + 1) + j + 1;
      previous_index := (i - 1) * (p_points + 1) + (j - 1) + 1;
      best_cost := costs[previous_index];
      best_length := path_lengths[previous_index];
      candidate_index := (i - 1) * (p_points + 1) + j + 1;
      if costs[candidate_index] < best_cost then
        best_cost := costs[candidate_index];
        best_length := path_lengths[candidate_index];
      end if;
      candidate_index := i * (p_points + 1) + (j - 1) + 1;
      if costs[candidate_index] < best_cost then
        best_cost := costs[candidate_index];
        best_length := path_lengths[candidate_index];
      end if;
      costs[cell_index] := best_cost + power(
        (first_values[i] - second_values[j])::double precision, 2
      );
      path_lengths[cell_index] := best_length + 1;
    end loop;
  end loop;
  cell_index := p_points * (p_points + 1) + p_points + 1;
  if path_lengths[cell_index] = 0 then return 0; end if;
  distance_value := sqrt(costs[cell_index] / path_lengths[cell_index]);
  return exp(-distance_value / p_scale);
end;
$$;
revoke all on function public.dtw_similarity(real[], real[], integer, integer, double precision, double precision) from public, anon, authenticated;

create or replace function public.recompute_hazard(p_hazard_id bigint)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  hazard_category text;
  actual_trips integer;
  device_count integer;
  hit_count integer;
  pothole_shape_devices integer;
  center_lon double precision;
  center_lat double precision;
  heading_value double precision;
  latest_hit timestamptz;
  earliest_hit timestamptz;
  confidence_value real;
  trip_weight double precision;
  shape_value double precision;
  shape_share double precision;
  shape_similarity double precision;
  recency_value double precision;
  score_value double precision;
  has_class_detection boolean;
  should_confirm boolean;
  old_status text;
begin
  select category, status into hazard_category, old_status
  from public.hazards where id = p_hazard_id;
  if not found then return; end if;

  select count(*) into hit_count
  from public.events e
  join public.devices d on d.id = e.device_id
  where e.hazard_id = p_hazard_id and not d.blocked;
  if hit_count = 0 then
    delete from public.hazards where id = p_hazard_id;
    return;
  end if;

  select
    sum(st_x(e.geom::geometry) * case when e.kind in ('paired', 'imu') then 2.0 else 1.0 end)
      / nullif(sum(case when e.kind in ('paired', 'imu') then 2.0 else 1.0 end), 0),
    sum(st_y(e.geom::geometry) * case when e.kind in ('paired', 'imu') then 2.0 else 1.0 end)
      / nullif(sum(case when e.kind in ('paired', 'imu') then 2.0 else 1.0 end), 0),
    degrees(atan2(avg(sin(radians(e.heading))), avg(cos(radians(e.heading))))),
    min(e.recorded_at),
    max(e.recorded_at),
    max(case when e.model_class = hazard_category then e.model_conf else 0 end)
  into center_lon, center_lat, heading_value, earliest_hit, latest_hit, confidence_value
  from public.events e
  join public.devices d on d.id = e.device_id
  where e.hazard_id = p_hazard_id and not d.blocked;

  with qualifying as (
    select e.device_id, e.trip_id,
      max(case
        when e.kind in ('camera', 'manual') or e.low_accuracy or d.created_at > now() - interval '24 hours'
          then 0.5
        else 1.0
      end) as trip_weight
    from public.events e
    join public.devices d on d.id = e.device_id
    where e.hazard_id = p_hazard_id
      and not d.blocked
      and e.recorded_at >= now() - interval '30 days'
      and (
        (hazard_category = 'pothole' and (e.kind = 'paired' or (e.kind = 'imu' and e.shape = 'pothole')))
        or (hazard_category = 'crack' and e.kind in ('camera', 'paired')
          and e.model_class = 'crack' and e.model_conf >= 0.4)
        or e.kind = 'manual'
      )
    group by e.device_id, e.trip_id
  )
  select count(*), count(distinct device_id), coalesce(sum(trip_weight), 0)
  into actual_trips, device_count, trip_weight
  from qualifying;

  select count(distinct e.device_id) into pothole_shape_devices
  from public.events e
  join public.devices d on d.id = e.device_id
  where e.hazard_id = p_hazard_id and not d.blocked
    and e.recorded_at >= now() - interval '30 days'
    and e.shape = 'pothole' and e.kind in ('paired', 'imu');

  select coalesce(avg((e.shape = 'pothole')::integer), 0)
  into shape_share
  from public.events e
  join public.devices d on d.id = e.device_id
  where e.hazard_id = p_hazard_id and not d.blocked and e.kind in ('paired', 'imu');

  if hazard_category = 'pothole' then
    select coalesce(avg(public.dtw_similarity(a.imu_window, b.imu_window)), 0)
    into shape_similarity
    from public.events a
    join public.events b on a.id < b.id
    join public.devices da on da.id = a.device_id and not da.blocked
    join public.devices db on db.id = b.device_id and not db.blocked
    where a.hazard_id = p_hazard_id and b.hazard_id = p_hazard_id
      and a.shape = 'pothole' and b.shape = 'pothole'
      and a.imu_window is not null and b.imu_window is not null
      and a.recorded_at >= now() - interval '30 days'
      and b.recorded_at >= now() - interval '30 days'
      and st_dwithin(a.geom, b.geom, 15)
      and (
        a.heading is null or b.heading is null
        or least(abs(a.heading - b.heading), 360 - abs(a.heading - b.heading)) <= 45
      );
    shape_value := 0.6 * coalesce(shape_similarity, 0) + 0.4 * coalesce(shape_share, 0);
  else
    select coalesce(
      count(*) filter (where exists (
        select 1 from public.events e
        join public.devices d on d.id = e.device_id and not d.blocked
        where e.hazard_id = p_hazard_id and e.device_id = p.device_id
          and e.trip_id = p.trip_id and e.model_class = 'crack' and e.model_conf >= 0.4
      ))::double precision / nullif(count(*), 0),
      0
    )
    into shape_value
    from public.passes p
    where p.hazard_id = p_hazard_id and p.camera_active;
  end if;

  has_class_detection := exists (
    select 1 from public.events e
    join public.devices d on d.id = e.device_id
    where e.hazard_id = p_hazard_id and not d.blocked
      and e.model_class = hazard_category and e.model_conf >= 0.4
  );
  recency_value := case
    when latest_hit >= now() - interval '7 days' then 1
    when latest_hit <= now() - interval '30 days' then 0
    when latest_hit is null then 0
    else extract(epoch from (latest_hit - (now() - interval '30 days'))) / extract(epoch from interval '23 days')
  end;
  score_value := 0.4 * coalesce(confidence_value, 0)
    + 0.25 * (1 - exp(-0.5 * greatest(0, coalesce(trip_weight, 0) - 1)))
    + 0.25 * coalesce(shape_value, 0)
    + 0.1 * coalesce(recency_value, 0);
  should_confirm := has_class_detection
    and coalesce(device_count, 0) >= 2
    and (hazard_category <> 'pothole' or coalesce(pothole_shape_devices, 0) >= 2)
    and score_value >= 0.7;

  update public.hazards h set
    geom = st_setsrid(st_makepoint(center_lon, center_lat), 4326)::extensions.geography,
    heading = heading_value,
    trips = coalesce(actual_trips, 0),
    devices = coalesce(device_count, 0),
    hits = hit_count,
    first_seen = coalesce(earliest_hit, h.first_seen),
    last_seen = coalesce(latest_hit, h.last_seen),
    severity_score = (
      select avg(e.severity_score) from public.events e
      join public.devices d on d.id = e.device_id
      where e.hazard_id = p_hazard_id and not d.blocked
        and e.shape = 'pothole' and e.severity_score is not null
    ),
    score = least(1, greatest(0, score_value)),
    score_parts = jsonb_build_object(
      'model', coalesce(confidence_value, 0),
      'crowd', 1 - exp(-0.5 * greatest(0, coalesce(trip_weight, 0) - 1)),
      'shape', coalesce(shape_value, 0),
      'recency', coalesce(recency_value, 0)
    ),
    ai_verified = has_class_detection,
    status = case when should_confirm and h.status = 'candidate' then 'confirmed' else h.status end,
    confirmed_at = case when should_confirm then coalesce(h.confirmed_at, now()) else h.confirmed_at end,
    status_changed_at = case when should_confirm and h.status = 'candidate' then now() else h.status_changed_at end
  where h.id = p_hazard_id;
end;
$$;
revoke all on function public.recompute_hazard(bigint) from public, anon, authenticated;
grant execute on function public.recompute_hazard(bigint) to service_role;

create or replace function public.housekeeping()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  expired_candidates integer;
  archived_hazards integer;
  expired_community integer;
  new_zones integer := 0;
  zone_candidate record;
begin
  update public.hazards set status = 'expired', status_changed_at = now()
  where status = 'candidate' and last_seen < now() - interval '30 days';
  get diagnostics expired_candidates = row_count;

  update public.hazards set status = 'archived', status_changed_at = now(), status_note = 'possibly_fixed_expired'
  where status = 'possibly_fixed' and last_seen < now() - interval '14 days';
  get diagnostics archived_hazards = row_count;

  update public.hazards set status = 'expired', status_changed_at = now(), status_note = 'community_report_expired'
  where category not in ('pothole', 'crack')
    and status in ('candidate', 'confirmed', 'possibly_fixed')
    and last_seen < now() - interval '7 days';
  get diagnostics expired_community = row_count;

  for zone_candidate in
    select st_setsrid(st_makepoint(
      avg(st_x(e.geom::geometry)),
      avg(st_y(e.geom::geometry))
    ), 4326)::extensions.geography as geom
    from public.events e
    join public.devices d on d.id = e.device_id and not d.blocked
    where e.outcome = 'bump_logged' and e.shape = 'bump'
      and e.recorded_at >= now() - interval '30 days'
    group by st_snaptogrid(e.geom::geometry, 15.0 / 111320.0)
    having count(distinct e.device_id::text || ':' || e.trip_id) >= 3
  loop
    if not exists (
      select 1 from public.events e
      join public.devices d on d.id = e.device_id and not d.blocked
      where e.kind in ('camera', 'paired')
        and e.model_class = 'pothole' and e.model_conf >= 0.4
        and st_dwithin(e.geom, zone_candidate.geom, 15)
    ) and not exists (
      select 1 from public.feature_zones z
      where z.created_by = 'auto' and st_dwithin(z.geom, zone_candidate.geom, 15)
    ) then
      insert into public.feature_zones (geom, reason, created_by)
      values (zone_candidate.geom, 'auto_bump', 'auto');
      new_zones := new_zones + 1;
    end if;
  end loop;

  delete from public.rate_limit_events where created_at < now() - interval '1 day';
  return jsonb_build_object(
    'expiredCandidates', expired_candidates,
    'archivedHazards', archived_hazards,
    'expiredCommunityHazards', expired_community,
    'newFeatureZones', new_zones,
    'ranAt', now()
  );
end;
$$;
revoke all on function public.housekeeping() from public, anon, authenticated;
grant execute on function public.housekeeping() to service_role;

do $$
declare
  existing_job bigint;
begin
  select jobid into existing_job from cron.job where jobname = 'roadwatch-housekeeping' limit 1;
  if existing_job is not null then
    perform cron.unschedule(existing_job);
  end if;
  perform cron.schedule('roadwatch-housekeeping', '*/15 * * * *', 'select public.housekeeping();');
end;
$$;
