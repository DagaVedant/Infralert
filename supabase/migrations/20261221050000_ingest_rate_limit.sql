-- Rate limit and save an upload in one transaction, so a refused or failed
-- upload does not use up the device's hourly allowance. Returns null when limited.
create function public.ingest_batch_limited(
  p_device_id uuid,
  p_trip jsonb,
  p_events jsonb,
  p_passes jsonb,
  p_events_limit integer,
  p_passes_limit integer,
  p_window_seconds integer
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  event_total integer := jsonb_array_length(p_events);
  pass_total integer := jsonb_array_length(p_passes);
begin
  insert into public.devices (id) values (p_device_id) on conflict (id) do nothing;
  -- the block undoes the events allowance when the passes are refused
  begin
    if event_total > 0 and not public.consume_rate_limit(
      p_device_id, 'events', p_events_limit, p_window_seconds, event_total
    ) then
      raise exception using errcode = 'RL429';
    end if;
    if pass_total > 0 and not public.consume_rate_limit(
      p_device_id, 'passes', p_passes_limit, p_window_seconds, pass_total
    ) then
      raise exception using errcode = 'RL429';
    end if;
  exception when sqlstate 'RL429' then
    return null;
  end;
  return public.ingest_batch(p_device_id, p_trip, p_events, p_passes);
end;
$$;
revoke all on function public.ingest_batch_limited(uuid, jsonb, jsonb, jsonb, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.ingest_batch_limited(uuid, jsonb, jsonb, jsonb, integer, integer, integer)
  to service_role;
