-- Query-path indexes for the Phase 7 review workspace. These are additive and
-- do not change row contents or tenant access policies.
create index if not exists audit_events_tenant_object_created_idx
  on public.audit_events(tenant_id,object_id,created_at desc);

create index if not exists validation_runs_tenant_shipment_revision_created_idx
  on public.validation_runs(tenant_id,shipment_id,revision_number,created_at desc);

create index if not exists validation_issues_tenant_run_severity_resolved_idx
  on public.validation_issues(tenant_id,validation_run_id,severity,resolved_at);

create index if not exists shipment_field_decisions_tenant_shipment_created_idx
  on public.shipment_field_decisions(tenant_id,shipment_id,created_at desc);

create unique index if not exists approvals_tenant_shipment_revision_uq
  on public.approvals(tenant_id,shipment_id,revision_number);
