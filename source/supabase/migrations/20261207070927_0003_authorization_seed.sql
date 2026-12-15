-- Seed stable role/permission catalogue. Tenant membership assignments are created by onboarding.
begin;
insert into public.permissions(code, description) values
 ('tenant.manage','Manage tenant settings'),
 ('users.invite','Invite tenant users'),
 ('users.manage','Manage tenant users and roles'),
 ('integrations.manage','Configure inbound integrations'),
 ('documents.read','View source documents'),
 ('documents.download','Download source documents'),
 ('shipments.read','View shipment records'),
 ('shipments.edit','Edit shipment data'),
 ('review.correct','Correct extracted fields'),
 ('review.resolve_conflict','Resolve document conflicts'),
 ('validation.override_blocker','Override validation blockers with a reason'),
 ('shipment.approve','Approve an exact shipment revision'),
 ('outputs.generate','Generate approved shipment outputs'),
 ('outputs.download','Download generated outputs'),
 ('reports.read','View tenant reports'),
 ('platform.tenant_support','Provide authorized platform tenant support'),
 ('platform.audit.read','Read platform-level audit records')
on conflict (code) do update set description=excluded.description;

insert into public.roles(code,name,scope) values
 ('company_admin','Company Admin','tenant'),
 ('operations_manager','Operations Manager','tenant'),
 ('document_officer','Document Officer','tenant'),
 ('reviewer_approver','Reviewer / Approver','tenant'),
 ('read_only_auditor','Read-only Auditor','tenant'),
 ('platform_support','Platform Support','platform')
on conflict (code) do update set name=excluded.name, scope=excluded.scope;

-- Company Admin receives tenant permissions only; platform privileges are never inherited.
insert into public.role_permissions(role_id,permission_code)
select r.id,p.code from public.roles r cross join public.permissions p
where r.code='company_admin' and p.code not in ('platform.tenant_support','platform.audit.read')
on conflict do nothing;

insert into public.role_permissions(role_id,permission_code)
select r.id,p.code from public.roles r join public.permissions p on p.code in
 ('documents.read','documents.download','shipments.read','shipments.edit','review.correct',
  'review.resolve_conflict','shipment.approve','outputs.generate','outputs.download','reports.read')
where r.code='operations_manager' on conflict do nothing;

insert into public.role_permissions(role_id,permission_code)
select r.id,p.code from public.roles r join public.permissions p on p.code in
 ('documents.read','documents.download','shipments.read','shipments.edit','review.correct')
where r.code='document_officer' on conflict do nothing;

insert into public.role_permissions(role_id,permission_code)
select r.id,p.code from public.roles r join public.permissions p on p.code in
 ('documents.read','shipments.read','review.correct','review.resolve_conflict','shipment.approve')
where r.code='reviewer_approver' on conflict do nothing;

insert into public.role_permissions(role_id,permission_code)
select r.id,p.code from public.roles r join public.permissions p on p.code in
 ('documents.read','shipments.read','reports.read')
where r.code='read_only_auditor' on conflict do nothing;

insert into public.role_permissions(role_id,permission_code)
select r.id,p.code from public.roles r join public.permissions p on p.code in
 ('platform.tenant_support','platform.audit.read')
where r.code='platform_support' on conflict do nothing;
commit;
