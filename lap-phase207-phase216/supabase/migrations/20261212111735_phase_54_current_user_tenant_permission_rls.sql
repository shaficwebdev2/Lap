-- Phase 54: RLS policies must call a helper that authenticated users can execute,
-- and the helper must derive identity from auth.uid() rather than caller input.
-- The prior helper accepted an arbitrary actor id and was service-role-only,
-- which made permission-based RLS policies unusable by authenticated requests.

begin;

create or replace function app_private.current_user_has_tenant_permission(
  target_tenant uuid,
  requested_permission text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.tenant_memberships m
    join public.tenants t on t.id = m.tenant_id
    join public.membership_roles mr
      on mr.tenant_id = m.tenant_id
     and mr.membership_id = m.id
    join public.roles r
      on r.id = mr.role_id
     and r.scope = 'tenant'
    join public.role_permissions rp on rp.role_id = r.id
    where m.user_id = (select auth.uid())
      and m.tenant_id = target_tenant
      and m.status = 'active'
      and t.status = 'active'
      and rp.permission_code = requested_permission
  );
$function$;

revoke all on function app_private.current_user_has_tenant_permission(uuid, text)
  from public, anon, authenticated;
grant execute on function app_private.current_user_has_tenant_permission(uuid, text)
  to authenticated;

-- Audit history remains restricted to company administrators.
drop policy if exists audit_events_company_admin_read on public.audit_events;
create policy audit_events_company_admin_read
  on public.audit_events
  for select
  to authenticated
  using (
    tenant_id is not null
    and app_private.current_user_has_tenant_permission(tenant_id, 'audit.read')
  );

-- Output-profile administration remains permission-specific and tenant-scoped.
drop policy if exists tenant_output_profile_change_requests_manager_read
  on public.tenant_output_profile_change_requests;
create policy tenant_output_profile_change_requests_manager_read
  on public.tenant_output_profile_change_requests
  for select
  to authenticated
  using (
    app_private.current_user_has_tenant_permission(tenant_id, 'outputs.manage_profile')
    or app_private.current_user_has_tenant_permission(tenant_id, 'outputs.approve_profile_change')
  );

drop policy if exists tenant_output_profile_preview_manager_read
  on public.tenant_output_profile_preview_runs;
create policy tenant_output_profile_preview_manager_read
  on public.tenant_output_profile_preview_runs
  for select
  to authenticated
  using (
    app_private.current_user_has_tenant_permission(tenant_id, 'outputs.manage_profile')
  );

-- Storage metadata policies use the same non-spoofable identity helper.
drop policy if exists tenant_admin_read_output_schemas on storage.objects;
create policy tenant_admin_read_output_schemas
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'shipment-schemas'
    and app_private.current_user_has_tenant_permission(
      ((storage.foldername(name))[1])::uuid,
      'outputs.manage_profile'
    )
  );

drop policy if exists tenant_members_read_generated_shipment_outputs on storage.objects;
create policy tenant_members_read_generated_shipment_outputs
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'shipment-outputs'
    and exists (
      select 1
      from public.outputs o
      where o.storage_bucket = 'shipment-outputs'
        and o.storage_object_key = objects.name
        and app_private.current_user_has_tenant_permission(o.tenant_id, 'outputs.download')
    )
  );

commit;
