-- Repair check from later drives. The clean-pass rule in ingest_batch only runs for hazards
-- that also have events in the same batch, so a drive that only passes a fixed spot never
-- counted. This trigger runs per pass row instead: five clean passes from five devices mark a
-- confirmed hazard possibly fixed, and a hit pass reopens a possibly fixed one. Same eligibility
-- as the clean-pass rule (IMU on, camera on for cracks). Row level security is unchanged.

create or replace function public.check_repair_from_pass()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  hazard_category_value text;
  clean_pass_count integer;
  clean_pass_devices integer;
  clean_passes boolean;
begin
  select h.category into hazard_category_value
  from public.hazards h
  where h.id = new.hazard_id and h.status in ('confirmed', 'possibly_fixed');
  if not found or not new.imu_active or (hazard_category_value = 'crack' and not new.camera_active) then
    return new;
  end if;

  if new.hit then
    update public.hazards set status = 'confirmed', status_changed_at = now(), status_note = null
    where id = new.hazard_id and status = 'possibly_fixed';
    return new;
  end if;

  select count(*), count(distinct recent.device_id), coalesce(bool_and(not recent.hit), false)
  into clean_pass_count, clean_pass_devices, clean_passes
  from (
    select p.hit, p.device_id
    from public.passes p
    where p.hazard_id = new.hazard_id and p.imu_active
      and (hazard_category_value <> 'crack' or p.camera_active)
    order by p.passed_at desc, p.trip_id, p.device_id
    limit 5
  ) recent;

  if clean_pass_count = 5 and clean_pass_devices = 5 and clean_passes then
    update public.hazards set status = 'possibly_fixed', status_changed_at = now(), status_note = 'clean_passes'
    where id = new.hazard_id and status = 'confirmed';
  end if;
  return new;
end;
$$;

create trigger passes_repair_check
  after insert or update of hit, passed_at, imu_active, camera_active on public.passes
  for each row execute function public.check_repair_from_pass();
