-- Days from first seen to fixed for hazards a crew or vote marked fixed.
-- Only the fixed_vote archive path counts; expired possibly_fixed rows are not a confirmed fix.
-- Security definer like list_hazards, executable by service_role only, so RLS on public.hazards is unchanged for clients.
create or replace function public.crew_fixed_days()
returns jsonb
language sql
security definer
set search_path = public, extensions, pg_temp
as $$
  select coalesce(jsonb_agg(fixed.days order by fixed.days), '[]'::jsonb)
  from (
    select greatest(0, extract(epoch from (h.status_changed_at - h.first_seen)) / 86400.0) as days
    from public.hazards h
    where h.status = 'archived' and h.status_note = 'fixed_vote'
  ) fixed;
$$;

revoke all on function public.crew_fixed_days() from public, anon, authenticated;
grant execute on function public.crew_fixed_days() to service_role;
