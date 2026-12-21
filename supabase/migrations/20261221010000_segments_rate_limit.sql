-- Issue #180. The segments function counts its own rate limit action, which the
-- original check refused, so every upload failed.
alter table public.rate_limit_events drop constraint rate_limit_events_action_check;
alter table public.rate_limit_events add constraint rate_limit_events_action_check
  check (action in ('events', 'passes', 'reports', 'votes', 'segments'));
