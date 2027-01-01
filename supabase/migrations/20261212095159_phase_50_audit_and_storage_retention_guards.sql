-- Phase 50: enforce the founder-approved audit visibility and no-ordinary-
-- permanent-deletion rules. This migration is intentionally additive and
-- does not delete shipment records, documents, or audit history.
begin;

insert into public.permissions (code, description)
values (
  'audit.read',
  'Read and export the company''s audit history'
)
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_code)
select r.id, 'audit.read'
from public.roles r
where r.scope = 'tenant'
  and r.code = 'company_admin'
on conflict do nothing;

-- The previous policy exposed audit records to every active tenant member.
-- Audit history is company-administrator-only under the confirmed decision.
drop policy if exists audit_events_member_read on public.audit_events;
drop policy if exists audit_events_company_admin_read on public.audit_events;
create policy audit_events_company_admin_read
  on public.audit_events
  for select
  to authenticated
  using (
    tenant_id is not null
    and app_private.has_tenant_permission(auth.uid(), tenant_id, 'audit.read')
  );

-- Shipment originals and all their versions remain retained. Ordinary
-- authenticated tenant users must not permanently delete source objects.
drop policy if exists "tenant members delete shipment documents" on storage.objects;

commit;
