create extension if not exists pgtap with schema extensions;

begin;

select plan(7);

select ok(not exists (
    select 1
    from (values
      ('devices'), ('trips'), ('hazards'), ('events'), ('passes'),
      ('feature_zones'), ('votes'), ('hazard_merges'), ('reports'), ('rate_limit_events'),
      ('hazard_status_log'), ('road_segment_reports')
    ) expected(table_name)
    where not exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = expected.table_name and c.relrowsecurity
    )
  ), 'RLS is enabled on every user-data table');

select ok(exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'hazards'
      and policyname = 'hazards_read_public_or_own_candidate'
      and cmd = 'SELECT' and qual like '%confirmed%' and qual like '%possibly_fixed%'
  ), 'public hazard policy limits public reads to public statuses');

select ok(exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'events'
      and policyname = 'events_read_self' and cmd = 'SELECT'
      and qual like '%device_id%' and qual like '%auth.uid%'
  ), 'event reads are limited to the owning device');

select ok(has_table_privilege('anon', 'public.events', 'SELECT')
  and not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'events' and 'anon' = any(roles)
  ), 'anonymous policy subqueries can run without exposing events');

select ok(not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename in ('devices', 'trips', 'hazards', 'events', 'passes',
        'feature_zones', 'votes', 'hazard_merges', 'reports', 'rate_limit_events',
        'hazard_status_log', 'road_segment_reports')
      and cmd <> 'SELECT'
  ) and not exists (
    select 1
    from (values
      ('devices'), ('trips'), ('hazards'), ('events'), ('passes'),
      ('feature_zones'), ('votes'), ('hazard_merges'), ('reports'), ('rate_limit_events'),
      ('hazard_status_log'), ('road_segment_reports')
    ) tables(table_name)
    cross join (values ('anon'), ('authenticated')) roles(role_name)
    cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) privileges(privilege)
    where has_table_privilege(roles.role_name, 'public.' || tables.table_name, privileges.privilege)
  ),
  'client roles have no write policies or table grants');

select ok(exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'user_settings' and c.relrowsecurity
  ) and (
    select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'user_settings'
      and coalesce(qual, '') || coalesce(with_check, '') like '%auth.uid%'
  ) = 3, 'synced settings are limited to their owner');

select ok(not has_table_privilege('anon', 'public.user_settings', 'SELECT')
  and not has_table_privilege('authenticated', 'public.user_settings', 'DELETE'),
  'anonymous visitors cannot read settings and nobody deletes them directly');

select * from finish();

rollback;
