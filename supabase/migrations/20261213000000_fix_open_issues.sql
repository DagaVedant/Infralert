-- Fixes for the open bug issues. The initial migration stays as first applied.

-- new p_severity parameter changes the signature
drop function if exists public.list_hazards(double precision, double precision, double precision, double precision, text, text, date, uuid, integer);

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
  clean_pass_devices integer;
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
      then p_device_id::text || '/' || (event_value->>'clientId') else null end;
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

  if not (select blocked from public.devices where id = p_device_id) then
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
  end if;

  for hazard_value in
    select distinct e.hazard_id
    from public.events e
    where e.device_id = p_device_id and e.trip_id = p_trip->>'id' and e.hazard_id is not null
  loop
    select category into hazard_category_value from public.hazards where id = hazard_value;
    if found then
      select count(*), count(distinct recent.device_id), coalesce(bool_and(not recent.hit), false)
      into clean_pass_count, clean_pass_devices, clean_passes
      from (
        select p.hit, p.device_id
        from public.passes p
        where p.hazard_id = hazard_value and p.imu_active
          and (hazard_category_value <> 'crack' or p.camera_active)
        order by p.passed_at desc, p.trip_id, p.device_id
        limit 5
      ) recent;
      if clean_pass_count = 5 and clean_pass_devices = 5 and clean_passes then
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
revoke all on function public.list_hazards(double precision, double precision, double precision, double precision, text, text, date, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.list_hazards(double precision, double precision, double precision, double precision, text, text, date, uuid, integer, text) to service_role;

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
  _report_attempt integer;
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
  for _report_attempt in 1..8 loop
    begin
      report_code_value := 'IA-' || upper(substr(md5(random()::text || clock_timestamp()::text || p_client_id::text), 1, 8));
      insert into public.reports (
        report_code, client_id, device_id, category, geom, approx_location, notes,
        photo_path, same_as_hazard_id, recurrence_of, hazard_id
      ) values (
        report_code_value, p_client_id, p_device_id, p_category, point_value, p_approx_location,
        p_notes, photo_path_value, p_same_as_hazard_id, p_recurrence_of, target_hazard
      );
      exit;
    exception when unique_violation then
      if _report_attempt = 8 then raise; end if;
    end;
  end loop;
  perform public.recompute_hazard(target_hazard);
  if p_category not in ('pothole', 'crack') and (
    select count(distinct r.device_id) from public.reports r
    join public.devices d on d.id = r.device_id
    where r.hazard_id = target_hazard
      and r.created_at >= now() - make_interval(secs => p_window_seconds)
      and d.created_at <= now() - interval '24 hours'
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
    select count(distinct v.device_id) into vote_count
    from public.votes v
    join public.devices d on d.id = v.device_id
    where v.hazard_id = p_hazard_id and v.vote = 'fixed'
      and d.created_at <= now() - interval '24 hours';
    if vote_count >= p_fixed_votes_to_archive then
      update public.hazards set status = 'archived', status_changed_at = now(), status_note = 'fixed_vote'
      where id = p_hazard_id;
    end if;
  elsif p_vote = 'not_pothole' then
    select count(distinct v.device_id) into vote_count
    from public.votes v
    join public.devices d on d.id = v.device_id
    where v.hazard_id = p_hazard_id and v.vote = 'not_pothole'
      and d.created_at <= now() - interval '24 hours';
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
      end) as weight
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
  select count(*), count(distinct device_id), coalesce(sum(weight), 0)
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
    with recent as (
      select e.id, e.imu_window, e.geom, e.heading
      from public.events e
      join public.devices d on d.id = e.device_id and not d.blocked
      where e.hazard_id = p_hazard_id
        and e.shape = 'pothole'
        and e.imu_window is not null
        and e.recorded_at >= now() - interval '30 days'
      order by e.recorded_at desc, e.id desc
      limit 100
    )
    select coalesce(avg(public.dtw_similarity(a.imu_window, b.imu_window)), 0)
    into shape_similarity
    from recent a
    join recent b on a.id < b.id
    where st_dwithin(a.geom, b.geom, 15)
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
