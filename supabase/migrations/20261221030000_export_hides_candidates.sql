-- Issue #183. status=all covers archived and dismissed hazards, but a candidate is
-- still visible only to a device that reported it.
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
      (p_status = 'all' and h.status <> 'candidate')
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
