-- Wrap auth.uid() in a scalar subquery so Postgres can evaluate it once per query.
drop policy if exists audit_events_company_admin_read on public.audit_events;
create policy audit_events_company_admin_read on public.audit_events
for select to authenticated
using(tenant_id is not null and app_private.has_tenant_permission((select auth.uid()),tenant_id,'audit.read'));
drop policy if exists tenant_output_profile_change_requests_manager_read on public.tenant_output_profile_change_requests;
create policy tenant_output_profile_change_requests_manager_read on public.tenant_output_profile_change_requests
for select to authenticated
using(app_private.has_tenant_permission((select auth.uid()),tenant_id,'outputs.manage_profile')
   or app_private.has_tenant_permission((select auth.uid()),tenant_id,'outputs.approve_profile_change'));
drop policy if exists tenant_output_profile_preview_manager_read on public.tenant_output_profile_preview_runs;
create policy tenant_output_profile_preview_manager_read on public.tenant_output_profile_preview_runs
for select to authenticated
using(app_private.has_tenant_permission((select auth.uid()),tenant_id,'outputs.manage_profile'));
