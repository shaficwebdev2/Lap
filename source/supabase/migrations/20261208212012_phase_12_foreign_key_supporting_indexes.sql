create index if not exists tenant_validation_profiles_created_by_idx on public.tenant_validation_profiles(created_by) where created_by is not null;
create index if not exists tenant_validation_profiles_updated_by_idx on public.tenant_validation_profiles(updated_by) where updated_by is not null;
create index if not exists validation_runs_tenant_profile_idx on public.validation_runs(tenant_id,profile_id) where profile_id is not null;
create index if not exists reconciliation_proposals_created_by_idx on public.shipment_reconciliation_proposals(created_by) where created_by is not null;
create index if not exists reconciliation_proposals_accepted_by_idx on public.shipment_reconciliation_proposals(accepted_by) where accepted_by is not null;
create index if not exists reconciliation_proposals_tenant_shipment_idx on public.shipment_reconciliation_proposals(tenant_id,shipment_id) where shipment_id is not null;
