-- Read-only verification for the Phase 111–113 Platform Owner Admin control plane.
-- Run in the Supabase SQL editor after migration 20261214114119 is applied.

select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       has_table_privilege('anon', c.oid, 'select') as anon_can_select,
       has_table_privilege('authenticated', c.oid, 'select') as authenticated_can_select,
       has_table_privilege('service_role', c.oid, 'select') as service_role_can_select
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'platform_admin_registry',
    'platform_settings',
    'platform_setting_versions',
    'platform_support_sessions',
    'platform_admin_audit'
  )
order by c.relname;

select p.proname as function_name,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'platform_admin_registry_grant',
    'platform_admin_registry_set_status',
    'platform_admin_set_setting',
    'platform_admin_support_session_open',
    'platform_admin_support_session_close'
  )
order by p.proname;

select 'platform_admin_registry' as table_name, count(*) as row_count from public.platform_admin_registry
union all select 'platform_settings', count(*) from public.platform_settings
union all select 'platform_setting_versions', count(*) from public.platform_setting_versions
union all select 'platform_support_sessions', count(*) from public.platform_support_sessions
union all select 'platform_admin_audit', count(*) from public.platform_admin_audit;
