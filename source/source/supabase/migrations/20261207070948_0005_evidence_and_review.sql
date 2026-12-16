-- Evidence-backed extraction and revision-safe review.
-- Apply after 0001-0004 to a disposable development database first.
begin;

alter table public.document_versions
  add constraint document_versions_tenant_document_id_uq
  unique (tenant_id,document_id,id);

create table public.document_processing_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  document_id uuid not null,
  document_version_id uuid not null,
  run_number integer not null check (run_number > 0),
  status text not null check (status in
    ('queued','running','succeeded','needs_review','failed','cancelled')),
  classification text not null default 'unknown',
  classification_confidence numeric(6,5)
    check (classification_confidence between 0 and 1),
  classification_calibrated boolean not null default false,
  ocr_engine text,
  ocr_engine_version text,
  extraction_engine text,
  extraction_engine_version text,
  schema_version text,
  calibration_version text,
  raw_text_sha256 text check (raw_text_sha256 is null or raw_text_sha256 ~ '^[a-f0-9]{64}$'),
  error_code text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id,id),
  unique (tenant_id,document_id,run_number),
  foreign key (tenant_id,document_id,document_version_id)
    references public.document_versions(tenant_id,document_id,id) on delete restrict
);

create table public.extracted_fields (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  processing_run_id uuid not null,
  field_name text not null check (field_name ~ '^[a-z][a-z0-9_.]{0,127}$'),
  candidate_index integer not null default 1 check (candidate_index > 0),
  value_json jsonb,
  field_state text not null check (field_state in
    ('present','missing','unreadable','ambiguous','not_present_in_source',
     'not_applicable')),
  ocr_confidence numeric(6,5) check (ocr_confidence between 0 and 1),
  extraction_confidence numeric(6,5)
    check (extraction_confidence between 0 and 1),
  confidence_status text not null check (confidence_status in
    ('high','medium','low','uncalibrated')),
  calibration_version text,
  reason_codes text[] not null default '{}',
  validation_status text not null default 'not_evaluated' check (validation_status in
    ('pass','warning','blocker','not_evaluated')),
  conflict_status text not null default 'none' check (conflict_status in
    ('none','possible','confirmed','resolved')),
  risk_level text not null default 'normal' check (risk_level in
    ('normal','high','critical')),
  review_required boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id,id),
  unique (tenant_id,processing_run_id,field_name,candidate_index),
  foreign key (tenant_id,processing_run_id)
    references public.document_processing_runs(tenant_id,id) on delete restrict,
  check (
    (confidence_status = 'uncalibrated' and extraction_confidence is null)
    or
    (confidence_status <> 'uncalibrated' and extraction_confidence is not null
      and calibration_version is not null)
  ),
  check ((field_state = 'present' and value_json is not null)
      or (field_state <> 'present' and value_json is null)),
  check (risk_level <> 'critical' or review_required),
  check (conflict_status not in ('possible','confirmed') or review_required),
  check (validation_status <> 'blocker' or review_required),
  check (field_state = 'present' or review_required),
  check (confidence_status <> 'uncalibrated' or review_required)
);

create table public.field_evidence (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  extracted_field_id uuid not null,
  page_number integer check (page_number is null or page_number > 0),
  source_text text not null check (length(trim(source_text)) > 0),
  bounding_box jsonb,
  table_reference text,
  evidence_kind text not null default 'ocr_text' check (evidence_kind in
    ('ocr_text','digital_pdf_text','table_cell','human_annotation')),
  created_at timestamptz not null default now(),
  unique (tenant_id,id),
  foreign key (tenant_id,extracted_field_id)
    references public.extracted_fields(tenant_id,id) on delete restrict,
  check (bounding_box is null or
    (jsonb_typeof(bounding_box) = 'array' and jsonb_array_length(bounding_box) = 4))
);

create index processing_runs_document_idx
  on public.document_processing_runs(tenant_id,document_id,run_number desc);
create index extracted_fields_run_idx
  on public.extracted_fields(tenant_id,processing_run_id,field_name);
create index extracted_fields_review_idx
  on public.extracted_fields(tenant_id,risk_level,review_required)
  where review_required = true;
create index field_evidence_field_idx
  on public.field_evidence(tenant_id,extracted_field_id);

-- Human decisions are attached to the exact revision they produced. They never
-- overwrite OCR candidates or their source evidence.
create table public.shipment_field_decisions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  shipment_id uuid not null,
  revision_number integer not null check (revision_number > 0),
  field_name text not null check (field_name ~ '^[a-z][a-z0-9_.]{0,127}$'),
  decision_type text not null check (decision_type in
    ('manually_corrected','human_confirmed','source_conflict_resolved','later_supplied','not_applicable')),
  value_json jsonb,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  reason text not null check (length(trim(reason)) between 1 and 2000),
  source_document_version_id uuid,
  source_page_number integer check (source_page_number is null or source_page_number > 0),
  evidence_excerpt text check (evidence_excerpt is null or length(evidence_excerpt) <= 2000),
  created_at timestamptz not null default now(),
  unique (tenant_id,id),
  unique (tenant_id,shipment_id,revision_number,field_name),
  foreign key (tenant_id,shipment_id,revision_number)
    references public.shipment_revisions(tenant_id,shipment_id,revision_number) on delete restrict,
  foreign key (tenant_id,source_document_version_id)
    references public.document_versions(tenant_id,id) on delete restrict,
  check (evidence_excerpt is null or length(trim(evidence_excerpt)) > 0),
  check ((source_page_number is null and evidence_excerpt is null)
      or (source_document_version_id is not null and evidence_excerpt is not null))
);
create index shipment_field_decisions_revision_idx
  on public.shipment_field_decisions(tenant_id,shipment_id,revision_number);

-- Source versions, shipment revisions, approvals and generated outputs are immutable.
-- New facts are represented by new versions/records, never in-place rewrites.
create or replace function app_private.reject_immutable_record_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% is immutable; create a new version instead', TG_TABLE_NAME;
end;
$$;
revoke all on function app_private.reject_immutable_record_mutation() from public, anon, authenticated;
create trigger document_versions_immutable before update or delete on public.document_versions
for each row execute function app_private.reject_immutable_record_mutation();
create trigger shipment_revisions_immutable before update or delete on public.shipment_revisions
for each row execute function app_private.reject_immutable_record_mutation();
create trigger approvals_immutable before update or delete on public.approvals
for each row execute function app_private.reject_immutable_record_mutation();
create trigger outputs_immutable before update or delete on public.outputs
for each row execute function app_private.reject_immutable_record_mutation();
create trigger shipment_field_decisions_immutable before update or delete on public.shipment_field_decisions
for each row execute function app_private.reject_immutable_record_mutation();

do $$
declare t text;
begin
  foreach t in array array['document_processing_runs','extracted_fields','field_evidence','shipment_field_decisions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (app_private.is_active_tenant_member(tenant_id))',
      t || '_member_read', t
    );
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
commit;
