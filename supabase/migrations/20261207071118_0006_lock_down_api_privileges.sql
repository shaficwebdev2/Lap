begin;
revoke all privileges on all tables in schema public from anon, authenticated;
grant select on public.tenants, public.tenant_memberships, public.membership_roles,
 public.integrations, public.inbound_events, public.inbound_attachments,
 public.documents, public.document_versions, public.audit_events,
 public.source_messages, public.shipments, public.shipment_revisions,
 public.shipment_documents, public.bills_of_lading, public.shipment_parties,
 public.containers, public.seals, public.conflicts, public.validation_runs,
 public.validation_issues, public.approvals, public.outputs,
 public.document_processing_runs, public.extracted_fields, public.field_evidence,
 public.shipment_field_decisions to authenticated;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
drop policy if exists roles_authenticated_read on public.roles;
drop policy if exists permissions_authenticated_read on public.permissions;
drop policy if exists role_permissions_authenticated_read on public.role_permissions;
create policy roles_authenticated_read on public.roles for select to authenticated using (true);
create policy permissions_authenticated_read on public.permissions for select to authenticated using (true);
create policy role_permissions_authenticated_read on public.role_permissions for select to authenticated using (true);
grant select on public.roles, public.permissions, public.role_permissions to authenticated;
drop policy if exists jobs_api_deny on public.jobs;
drop policy if exists outbox_api_deny on public.outbox;
create policy jobs_api_deny on public.jobs for all to anon, authenticated using (false) with check (false);
create policy outbox_api_deny on public.outbox for all to anon, authenticated using (false) with check (false);
alter default privileges in schema public revoke all privileges on tables from anon, authenticated;
commit;
