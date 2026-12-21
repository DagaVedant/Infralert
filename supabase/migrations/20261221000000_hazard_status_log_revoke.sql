-- the status log is written only by its trigger, so clients get no direct access
revoke all on public.hazard_status_log from public, anon, authenticated;
