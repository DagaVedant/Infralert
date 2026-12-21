-- Issue #181. A phone counts toward a cell only when it is over 24 hours old and
-- has driven at least 100 m there. A cell needs 5 such phones, and every public
-- number is rounded so one phone's share cannot be worked out by subtraction.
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
    c.lat_idx,
    c.lon_idx,
    (count(*) / 5 * 5)::integer,
    (round(sum(c.distance_m) / 500.0) * 500)::bigint,
    (round(sum(c.hazards) / 5.0) * 5)::bigint,
    (round(sum(c.hard_hits) / 5.0) * 5)::bigint
  from (
    select r.lat_idx, r.lon_idx, sum(r.distance_m) as distance_m,
      sum(r.hazards) as hazards, sum(r.hard_hits) as hard_hits
    from public.road_segment_reports r
    join public.devices d on d.id = r.device_id
    where r.lat_idx between p_min_lat_idx and p_max_lat_idx
      and r.lon_idx between p_min_lon_idx and p_max_lon_idx
      and r.updated_at >= now() - interval '90 days'
      and d.created_at <= now() - interval '24 hours'
      and not d.blocked
    group by r.lat_idx, r.lon_idx, r.device_id
    having sum(r.distance_m) >= 100
  ) c
  group by c.lat_idx, c.lon_idx
  having count(*) >= 5
  order by c.lat_idx, c.lon_idx
  limit 2000;
end;
$$;
