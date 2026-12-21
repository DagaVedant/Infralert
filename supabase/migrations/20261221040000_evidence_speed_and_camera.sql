-- Issues #178 and #179. Scoring needs each event's speed, to compare jolts by distance,
-- and whether its trip had the camera on, to count how often the camera agrees.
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
        'speedKmh', e.speed_kmh,
        'cameraActive', e.kind in ('camera', 'paired') or coalesce(t.camera_active, false),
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
