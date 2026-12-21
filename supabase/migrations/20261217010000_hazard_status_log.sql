-- Status history for hazards. The hazards row only keeps the latest status_changed_at, so a fixed
-- or reopened hazard had no stored time for those changes. Each status change now writes one row
-- here from a trigger, so the detail screen can show when a repair was marked and when it reopened.
-- Changes before this migration are not backfilled and are not shown. Row level security is on
-- with no policies, so only the service role (edge functions) can read or write this table.

create table public.hazard_status_log (
  id bigserial primary key,
  hazard_id bigint not null references public.hazards (id) on delete cascade,
  from_status text check (from_status is null or from_status in
    ('candidate', 'confirmed', 'possibly_fixed', 'archived', 'expired', 'dismissed')),
  to_status text not null check (to_status in
    ('candidate', 'confirmed', 'possibly_fixed', 'archived', 'expired', 'dismissed')),
  note text,
  changed_at timestamptz not null default now()
);
create index hazard_status_log_hazard_idx on public.hazard_status_log (hazard_id, changed_at, id);
alter table public.hazard_status_log enable row level security;
revoke all on public.hazard_status_log from public, anon, authenticated;

create or replace function public.log_hazard_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.hazard_status_log (hazard_id, from_status, to_status, note)
  values (new.id, old.status, new.status, new.status_note);
  return new;
end;
$$;

revoke all on function public.log_hazard_status() from public, anon, authenticated;

create trigger hazards_status_log
  after update of status on public.hazards
  for each row when (old.status is distinct from new.status)
  execute function public.log_hazard_status();
