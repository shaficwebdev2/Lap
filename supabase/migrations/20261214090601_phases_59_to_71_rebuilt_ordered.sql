-- Phases 59-71: durable provenance, safe intake, review, validation, exception and notification foundations.
-- Rebuilt deployment migration: ordered table creation and constraints; remote Phases 57-58 are already installed.
begin;
alter table public.outbox add constraint outbox_tenant_id_id_uq unique(tenant_id,id);
alter table public.document_processing_runs add constraint document_processing_runs_tenant_document_id_uq unique(tenant_id,document_id,id);
alter table public.extracted_fields add column quality_score numeric(6,5) check(quality_score is null or quality_score between 0 and 1);
alter table public.extracted_fields add column quality_reasons text[] not null default '{}';
alter table public.extracted_fields add column calibrated_confidence numeric(6,5) check(calibrated_confidence is null or calibrated_confidence between 0 and 1);
-- calibration_bins is declared with its table below; do not ALTER a table before it exists.

create table public.shipment_identity_aliases (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
 shipment_id uuid not null, identifier_type text not null check(identifier_type in ('MBL','HBL','BL','CONTAINER','INVOICE','DELIVERY_ORDER','CUSTOMER_REFERENCE')),
 source_value text not null check(length(trim(source_value)) between 1 and 200), normalized_value text not null check(length(normalized_value) between 1 and 200),
 source_document_id uuid, confirmed_by uuid references auth.users(id) on delete restrict, confirmed_at timestamptz,
 created_at timestamptz not null default now(), unique(tenant_id,id),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict,
 foreign key(tenant_id,source_document_id) references public.documents(tenant_id,id) on delete restrict,
 check((confirmed_by is null)=(confirmed_at is null))
);
create index shipment_identity_alias_lookup_idx on public.shipment_identity_aliases(tenant_id,identifier_type,normalized_value);

create table public.field_provenance_records (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, extracted_field_id uuid not null,
 document_id uuid not null, document_version_id uuid not null, processing_run_id uuid not null,
 provenance_version integer not null default 1 check(provenance_version=1), source_page_number integer,
 source_text_excerpt text, bounding_box jsonb, extraction_engine text, extraction_engine_version text,
 profile_version text, evidence_ids uuid[] not null default '{}', provenance_hash text not null check(provenance_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(), unique(tenant_id,id), unique(tenant_id,extracted_field_id),
 foreign key(tenant_id,extracted_field_id) references public.extracted_fields(tenant_id,id) on delete restrict,
 foreign key(tenant_id,document_id,document_version_id) references public.document_versions(tenant_id,document_id,id) on delete restrict,
 foreign key(tenant_id,document_id,processing_run_id) references public.document_processing_runs(tenant_id,document_id,id) on delete restrict,
 check(source_page_number is null or source_page_number>0),
 check(bounding_box is null or (jsonb_typeof(bounding_box)='array' and jsonb_array_length(bounding_box)=4))
);
create index field_provenance_field_idx on public.field_provenance_records(tenant_id,extracted_field_id);

create or replace function public.persist_field_quality_scores(p_tenant_id uuid,p_processing_run_id uuid,p_scores jsonb)
returns integer language plpgsql security definer set search_path='' as $function$
declare v_updated integer;v_count integer;
begin
 if p_tenant_id is null or p_processing_run_id is null or jsonb_typeof(p_scores) is distinct from 'array' or jsonb_array_length(p_scores)>5000 then raise exception 'INVALID_FIELD_QUALITY_PAYLOAD' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_scores) x where coalesce(x->>'field_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or (x->'quality_score' is not null and x->'quality_score'<>'null'::jsonb and (jsonb_typeof(x->'quality_score')<>'number' or (x->>'quality_score')::numeric not between 0 and 1)) or jsonb_typeof(x->'quality_reasons') is distinct from 'array' or jsonb_array_length(x->'quality_reasons')>50 or jsonb_typeof(x->'review_required') is distinct from 'boolean' or (x->'calibrated_confidence' is not null and x->'calibrated_confidence'<>'null'::jsonb and (jsonb_typeof(x->'calibrated_confidence')<>'number' or (x->>'calibrated_confidence')::numeric not between 0 and 1)) or coalesce(x->>'confidence_status','') not in ('high','medium','low','uncalibrated') or (x->>'confidence_status'='uncalibrated' and (x->'calibrated_confidence'<>'null'::jsonb or nullif(x->>'calibration_version','') is not null)) or (x->>'confidence_status'<>'uncalibrated' and (x->'calibrated_confidence'='null'::jsonb or nullif(x->>'calibration_version','') is null))) then raise exception 'INVALID_FIELD_QUALITY_RECORD' using errcode='22023';end if;
 select count(*) into v_count from jsonb_array_elements(p_scores);
 if v_count<>(select count(distinct x->>'field_id') from jsonb_array_elements(p_scores) x) then raise exception 'DUPLICATE_FIELD_QUALITY_RECORD' using errcode='22023';end if;
 update public.extracted_fields f set quality_score=case when x->'quality_score'='null'::jsonb then null else (x->>'quality_score')::numeric end,
  quality_reasons=array(select jsonb_array_elements_text(x->'quality_reasons')),review_required=(x->>'review_required')::boolean,
  calibrated_confidence=case when x->'calibrated_confidence'='null'::jsonb then null else (x->>'calibrated_confidence')::numeric end,
  calibration_version=nullif(x->>'calibration_version',''),confidence_status=x->>'confidence_status'
 from jsonb_array_elements(p_scores) x where f.tenant_id=p_tenant_id and f.processing_run_id=p_processing_run_id and f.id=(x->>'field_id')::uuid;
 get diagnostics v_updated=row_count;
 if v_updated<>v_count then raise exception 'FIELD_QUALITY_RECORD_SET_MISMATCH' using errcode='40001';end if;
 return v_updated;
end;$function$;
revoke all on function public.persist_field_quality_scores(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.persist_field_quality_scores(uuid,uuid,jsonb) to service_role;

create table public.extraction_calibration_evaluations (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
 document_type text not null, field_name text not null, calibration_version text not null,
 sample_size integer not null check(sample_size>0), exact_matches integer not null check(exact_matches between 0 and sample_size),
 brier_score numeric(8,7) check(brier_score between 0 and 1), held_out boolean not null default false,
 calibration_bins jsonb not null default '[]'::jsonb check(jsonb_typeof(calibration_bins)='array'),
 dataset_digest text not null check(dataset_digest ~ '^[a-f0-9]{64}$'), evaluated_by uuid references auth.users(id) on delete restrict,
 evaluated_at timestamptz not null default now(), unique(tenant_id,id),
 unique(tenant_id,document_type,field_name,calibration_version,dataset_digest)
);

create table public.document_security_scans (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, document_id uuid not null, document_version_id uuid not null,
 scanner_name text not null, scanner_version text, scan_status text not null check(scan_status in ('pending','running','clean','infected','error','unsupported')),
 detected_mime_type text not null, sha256_hex text not null check(sha256_hex ~ '^[a-f0-9]{64}$'),
 threat_name text, error_code text, scanned_at timestamptz, released_at timestamptz, released_by uuid references auth.users(id) on delete restrict, released_actor_kind text check(released_actor_kind in ('user','system')),
 created_at timestamptz not null default now(), unique(tenant_id,id),
 foreign key(tenant_id,document_id,document_version_id) references public.document_versions(tenant_id,document_id,id) on delete restrict,
 check((released_at is null and released_by is null and released_actor_kind is null) or (scan_status='clean' and released_at is not null and released_actor_kind='user' and released_by is not null) or (scan_status='clean' and released_at is not null and released_actor_kind='system' and released_by is null))
);
create index document_security_scan_latest_idx on public.document_security_scans(tenant_id,document_version_id,created_at desc);

create table public.document_security_scan_events (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, scan_id uuid not null, event_type text not null check(event_type in ('scan_recorded','released','blocked','rescan_requested')), actor_user_id uuid references auth.users(id) on delete restrict, reason text, metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(), unique(tenant_id,id), foreign key(tenant_id,scan_id) references public.document_security_scans(tenant_id,id) on delete restrict
);

create table public.intake_receipts (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
 provider text not null check(provider in ('gmail','microsoft_graph','meta_whatsapp','manual_upload')),
 provider_event_id text not null, attachment_reference text, idempotency_key text not null check(idempotency_key ~ '^[a-f0-9]{64}$'),
 receipt_state text not null check(receipt_state in ('registered','stored','verified','quarantined','processing','completed','retryable_failure','dead_letter')),
 inbound_event_id uuid, document_id uuid, document_version_id uuid, original_sha256 text check(original_sha256 is null or original_sha256 ~ '^[a-f0-9]{64}$'),
 last_error_code text, received_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(tenant_id,id), unique(tenant_id,idempotency_key),
 foreign key(tenant_id,inbound_event_id) references public.inbound_events(tenant_id,id) on delete restrict,
 foreign key(tenant_id,document_id) references public.documents(tenant_id,id) on delete restrict,
 foreign key(tenant_id,document_id,document_version_id) references public.document_versions(tenant_id,document_id,id) on delete restrict
);
create index intake_receipts_state_idx on public.intake_receipts(tenant_id,receipt_state,received_at);

create table public.job_attempt_history (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, job_id uuid not null,
 attempt_number integer not null check(attempt_number>0), worker_id text not null,
 started_at timestamptz not null, finished_at timestamptz, outcome text check(outcome in ('succeeded','yielded','retryable_failure','permanent_failure','lease_expired','cancelled')),
 error_code text, duration_ms bigint check(duration_ms is null or duration_ms>=0), created_at timestamptz not null default now(), unique(tenant_id,id),
 unique(tenant_id,job_id,attempt_number), foreign key(tenant_id,job_id) references public.jobs(tenant_id,id) on delete restrict,
 check((finished_at is null)=(outcome is null))
);
create index job_attempt_history_job_idx on public.job_attempt_history(tenant_id,job_id,attempt_number desc);

create table public.review_decision_history (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid not null,
 revision_number integer not null, decision text not null check(decision in ('approved','rejected','returned_for_correction','correction_submitted')),
 actor_user_id uuid not null references auth.users(id) on delete restrict, reason text not null check(length(trim(reason)) between 1 and 2000),
 revision_hash text not null check(revision_hash ~ '^[a-f0-9]{64}$'), created_at timestamptz not null default now(), unique(tenant_id,id),
 foreign key(tenant_id,shipment_id,revision_number) references public.shipment_revisions(tenant_id,shipment_id,revision_number) on delete restrict
);
create index review_decision_history_shipment_idx on public.review_decision_history(tenant_id,shipment_id,created_at desc);



create table public.operational_exceptions (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid,
 intake_receipt_id uuid, document_id uuid, exception_type text not null,
 status text not null default 'open' check(status in ('open','assigned','waiting_customer','waiting_internal','resolved','closed')),
 severity text not null check(severity in ('info','warning','high','critical')), owner_user_id uuid references auth.users(id) on delete restrict,
 reason_code text not null, description text not null check(length(description)<=4000), due_at timestamptz,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 resolved_at timestamptz, unique(tenant_id,id),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict,
 foreign key(tenant_id,intake_receipt_id) references public.intake_receipts(tenant_id,id) on delete restrict,
 foreign key(tenant_id,document_id) references public.documents(tenant_id,id) on delete restrict,
 check(num_nonnulls(shipment_id,intake_receipt_id,document_id)>=1)
);
create index operational_exceptions_queue_idx on public.operational_exceptions(tenant_id,status,severity,due_at);

create table public.operational_exception_events (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, exception_id uuid not null,
 from_status text, to_status text not null, actor_user_id uuid references auth.users(id) on delete restrict,
 reason text not null check(length(trim(reason)) between 1 and 1000), metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(), unique(tenant_id,id),
 foreign key(tenant_id,exception_id) references public.operational_exceptions(tenant_id,id) on delete restrict
);

create table public.notification_delivery_attempts (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, outbox_event_id uuid not null,
 attempt_number integer not null check(attempt_number>0), provider text not null, channel text not null,
 outcome text not null check(outcome in ('accepted','delivered','failed','unknown')),
 provider_message_id text, error_code text, attempted_at timestamptz not null default now(),
 unique(tenant_id,id), unique(tenant_id,outbox_event_id,attempt_number), foreign key(tenant_id,outbox_event_id) references public.outbox(tenant_id,id) on delete restrict
);
create index notification_delivery_event_idx on public.notification_delivery_attempts(tenant_id,outbox_event_id,attempt_number desc);

create table public.notification_reminder_state (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid not null,
 source_outbox_event_id uuid not null, reason text not null check(length(trim(reason)) between 1 and 2000),
 interval_hours integer not null default 24 check(interval_hours between 1 and 720),
 reminder_count integer not null default 0 check(reminder_count>=0), next_reminder_at timestamptz not null,
 max_reminders integer not null default 3 check(max_reminders between 0 and 20), completed_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(tenant_id,id),
 unique(tenant_id,source_outbox_event_id),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict,
 foreign key(tenant_id,source_outbox_event_id) references public.outbox(tenant_id,id) on delete restrict
);
create index notification_reminder_due_idx on public.notification_reminder_state(next_reminder_at) where completed_at is null;

create or replace function app_private.seed_missing_information_reminder()
returns trigger language plpgsql set search_path='' as $function$
declare v_hours integer:=24;v_max integer:=3;v_enabled boolean:=false;
begin
 if new.event_type<>'shipment.missing_information_requested' or coalesce(new.payload->>'reminder','false')='true' then return new;end if;
 select p.enabled,p.interval_hours,p.max_reminders into v_enabled,v_hours,v_max from public.notification_reminder_policies p where p.tenant_id=new.tenant_id and p.event_type='shipment.missing_information_requested';
 if not found or not v_enabled then return new;end if;
 insert into public.notification_reminder_state(tenant_id,shipment_id,source_outbox_event_id,reason,interval_hours,next_reminder_at,max_reminders)
 values(new.tenant_id,new.aggregate_id,new.id,left(coalesce(new.payload->>'reason','Additional information is required.'),2000),v_hours,now()+make_interval(hours=>v_hours),v_max)
 on conflict(tenant_id,source_outbox_event_id) do nothing;
 return new;
end;$function$;
create trigger outbox_seed_missing_information_reminder after insert on public.outbox
for each row execute function app_private.seed_missing_information_reminder();

create or replace function public.dispatch_due_missing_information_reminders(p_limit integer default 50)
returns integer language plpgsql security definer set search_path='' as $function$
declare v_state record;v_sent integer:=0;v_route boolean;
begin
 if p_limit is null or p_limit not between 1 and 200 then raise exception 'INVALID_REMINDER_BATCH_LIMIT' using errcode='22023';end if;
 update public.notification_reminder_state s set completed_at=now(),updated_at=now() from public.outbox o left join public.shipments sh on sh.tenant_id=o.tenant_id and sh.id=o.aggregate_id where s.tenant_id=o.tenant_id and s.source_outbox_event_id=o.id and s.completed_at is null and (o.dead_lettered_at is not null or sh.state is distinct from 'needs_information');
 for v_state in select s.* from public.notification_reminder_state s join public.shipments sh on sh.tenant_id=s.tenant_id and sh.id=s.shipment_id
 join public.outbox original_event on original_event.tenant_id=s.tenant_id and original_event.id=s.source_outbox_event_id and original_event.published_at is not null
 where s.completed_at is null and s.next_reminder_at<=now() and s.reminder_count<s.max_reminders and sh.state='needs_information'
 order by s.next_reminder_at,s.id for update of s skip locked limit p_limit loop
  select exists(select 1 from public.tenant_notification_routes r where r.tenant_id=v_state.tenant_id and r.enabled=true) into v_route;
  if not v_route then update public.notification_reminder_state set next_reminder_at=now()+interval '6 hours',updated_at=now() where id=v_state.id;continue;end if;
  insert into public.outbox(tenant_id,event_type,schema_version,aggregate_type,aggregate_id,payload,correlation_id,available_at)
  values(v_state.tenant_id,'shipment.missing_information_requested',1,'shipment',v_state.shipment_id,
   jsonb_build_object('shipment_id',v_state.shipment_id,'reason',v_state.reason,'reminder',true,'reminder_number',v_state.reminder_count+1),gen_random_uuid()::text,now());
  update public.notification_reminder_state set reminder_count=reminder_count+1,
   next_reminder_at=now()+make_interval(hours=>v_state.interval_hours),completed_at=case when reminder_count+1>=max_reminders then now() else null end,updated_at=now()
   where id=v_state.id;
  v_sent:=v_sent+1;
 end loop;
 return v_sent;
end;$function$;
revoke all on function public.dispatch_due_missing_information_reminders(integer) from public,anon,authenticated;
grant execute on function public.dispatch_due_missing_information_reminders(integer) to service_role;

create table public.notification_reminder_policies (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
 event_type text not null, enabled boolean not null default false, interval_hours integer not null default 24 check(interval_hours between 1 and 720),
 max_reminders integer not null default 3 check(max_reminders between 0 and 20),
 created_by uuid references auth.users(id) on delete restrict, updated_at timestamptz not null default now(), unique(tenant_id,id), unique(tenant_id,event_type)
);


-- Master B/L and multi-entry manifest documents are parent references and may
-- legitimately be linked to multiple distinct shipment groups. House B/Ls remain single-shipment.
create or replace function app_private.document_is_multi_shipment_parent(p_tenant_id uuid,p_document_id uuid)
returns boolean language sql stable security definer set search_path='' as $function$
 select exists(
  select 1 from public.documents d
  where d.tenant_id=p_tenant_id and d.id=p_document_id and (
   d.document_type='cargo_manifest' or d.document_type='master_bill_of_lading' or
   exists(select 1 from public.document_versions dv join public.document_processing_runs r on r.tenant_id=dv.tenant_id and r.document_id=dv.document_id and r.document_version_id=dv.id
    join public.extracted_fields f on f.tenant_id=r.tenant_id and f.processing_run_id=r.id
    where dv.tenant_id=d.tenant_id and dv.document_id=d.id and dv.version_number=d.current_version and f.field_name='bill_of_lading_type' and f.field_state='present' and f.candidate_index=1 and f.value_json #>> '{}'='master'
     and not exists(select 1 from public.extracted_fields h where h.tenant_id=r.tenant_id and h.processing_run_id=r.id and h.field_name='house_bill_number' and h.field_state='present' and h.candidate_index=1))
  )
 );
$function$;
revoke all on function app_private.document_is_multi_shipment_parent(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.document_is_multi_shipment_parent(uuid,uuid) to service_role;

create or replace function public.review_create_reconciliation_proposals(p_tenant_id uuid,p_actor_user_id uuid,p_proposals jsonb)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_proposal jsonb;v_doc text;v_doc_ids uuid[];v_count integer;v_id uuid;v_created integer:=0;v_existing integer:=0;v_results jsonb:='[]'::jsonb;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'reconciliation.run') then raise exception 'RECONCILIATION_RUN_PERMISSION_REQUIRED' using errcode='42501';end if;
 if jsonb_typeof(p_proposals) is distinct from 'array' or jsonb_array_length(p_proposals)>100 then raise exception 'INVALID_RECONCILIATION_PROPOSALS' using errcode='22023';end if;
 for v_proposal in select value from jsonb_array_elements(p_proposals) loop
  if jsonb_typeof(v_proposal->'document_ids') is distinct from 'array' or jsonb_array_length(v_proposal->'document_ids') not between 2 and 100 or coalesce(v_proposal->>'proposal_hash','') !~ '^[a-f0-9]{64}$' or jsonb_typeof(v_proposal->'matched_identifiers') is distinct from 'array' or jsonb_typeof(v_proposal->'conflicts') is distinct from 'array' or jsonb_typeof(v_proposal->'source_snapshot') is distinct from 'object' or (v_proposal->'source_snapshot'->>'version')<>'1' or jsonb_typeof(v_proposal->'source_snapshot'->'documents') is distinct from 'array' then raise exception 'INVALID_RECONCILIATION_PROPOSAL' using errcode='22023';end if;
  v_doc_ids:=array[]::uuid[];for v_doc in select jsonb_array_elements_text(v_proposal->'document_ids') loop if v_doc !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'INVALID_RECONCILIATION_DOCUMENT_ID' using errcode='22023';end if;v_doc_ids:=array_append(v_doc_ids,v_doc::uuid);end loop;
  if cardinality(v_doc_ids)<>(select count(distinct x) from unnest(v_doc_ids) x) or jsonb_array_length(v_proposal->'source_snapshot'->'documents')<>cardinality(v_doc_ids) then raise exception 'DUPLICATE_RECONCILIATION_DOCUMENT_ID' using errcode='22023';end if;
  select count(distinct id) into v_count from public.documents where tenant_id=p_tenant_id and id=any(v_doc_ids);if v_count<>cardinality(v_doc_ids) then raise exception 'RECONCILIATION_DOCUMENT_NOT_FOUND' using errcode='P0002';end if;
  if exists(select 1 from public.shipment_documents sd where sd.tenant_id=p_tenant_id and sd.document_id=any(v_doc_ids) and not app_private.document_is_multi_shipment_parent(p_tenant_id,sd.document_id)) then raise exception 'RECONCILIATION_DOCUMENT_ALREADY_LINKED' using errcode='40001';end if;
  if exists(select 1 from jsonb_array_elements(v_proposal->'source_snapshot'->'documents') as snap(doc) where not ((snap.doc->>'document_id')::uuid=any(v_doc_ids))) then raise exception 'INVALID_RECONCILIATION_SOURCE_SNAPSHOT' using errcode='22023';end if;
  insert into public.shipment_reconciliation_proposals(tenant_id,proposal_hash,matched_identifiers,conflicts,source_snapshot,created_by) values(p_tenant_id,v_proposal->>'proposal_hash',v_proposal->'matched_identifiers',v_proposal->'conflicts',v_proposal->'source_snapshot',p_actor_user_id) on conflict(tenant_id,proposal_hash) do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.shipment_reconciliation_proposals where tenant_id=p_tenant_id and proposal_hash=v_proposal->>'proposal_hash';v_existing:=v_existing+1;else insert into public.shipment_reconciliation_proposal_documents(tenant_id,proposal_id,document_id) select p_tenant_id,v_id,unnest(v_doc_ids);v_created:=v_created+1;end if;
  v_results:=v_results||jsonb_build_array(jsonb_build_object('proposal_id',v_id,'proposal_hash',v_proposal->>'proposal_hash'));
 end loop;return jsonb_build_object('created_count',v_created,'existing_count',v_existing,'proposals',v_results);
end;$function$;

create or replace function public.review_accept_reconciliation_proposal(p_tenant_id uuid,p_proposal_id uuid,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_proposal public.shipment_reconciliation_proposals%rowtype;v_doc_ids uuid[];v_doc uuid;v_shipment_id uuid;v_hash text;v_conflict jsonb;v_candidates jsonb;v_severity text;v_field text;v_conflict_count integer:=0;v_next integer;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'reconciliation.accept') then raise exception 'RECONCILIATION_ACCEPT_PERMISSION_REQUIRED' using errcode='42501';end if;
 select * into v_proposal from public.shipment_reconciliation_proposals where id=p_proposal_id and tenant_id=p_tenant_id for update;if not found then raise exception 'RECONCILIATION_PROPOSAL_NOT_FOUND' using errcode='P0002';end if;
 if v_proposal.status='accepted' and v_proposal.shipment_id is not null then return jsonb_build_object('proposal_id',p_proposal_id,'shipment_id',v_proposal.shipment_id,'already_accepted',true,'lifecycle_version',v_proposal.lifecycle_version);end if;
 if v_proposal.status<>'pending_review' then raise exception 'RECONCILIATION_PROPOSAL_NOT_PENDING' using errcode='40001';end if;
 select array_agg(document_id order by document_id) into v_doc_ids from public.shipment_reconciliation_proposal_documents where tenant_id=p_tenant_id and proposal_id=p_proposal_id;
 if coalesce(cardinality(v_doc_ids),0) not between 2 and 100 then raise exception 'RECONCILIATION_PROPOSAL_DOCUMENT_COUNT_INVALID' using errcode='22023';end if;
 if not app_private.reconciliation_source_snapshot_is_current(p_tenant_id,v_proposal.source_snapshot,v_doc_ids) then raise exception 'RECONCILIATION_SOURCE_SNAPSHOT_STALE' using errcode='40001';end if;
 for v_doc in select unnest(v_doc_ids) order by 1 loop perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant_id::text||':'||v_doc::text,0));end loop;
 if exists(select 1 from public.shipment_documents sd where sd.tenant_id=p_tenant_id and sd.document_id=any(v_doc_ids) and not app_private.document_is_multi_shipment_parent(p_tenant_id,sd.document_id)) then raise exception 'RECONCILIATION_DOCUMENT_ALREADY_LINKED' using errcode='40001';end if;
 v_shipment_id:=gen_random_uuid();insert into public.shipments(id,tenant_id,display_reference,state,current_revision) values(v_shipment_id,p_tenant_id,'RECON-'||upper(substr(replace(v_shipment_id::text,'-',''),1,12)),'needs_review',1);
 v_hash:=encode(extensions.digest(convert_to('{}'::jsonb::text,'UTF8'),'sha256'),'hex');insert into public.shipment_revisions(tenant_id,shipment_id,revision_number,revision_hash,canonical_data,created_by) values(p_tenant_id,v_shipment_id,1,v_hash,'{}'::jsonb,p_actor_user_id);
 insert into public.shipment_documents(tenant_id,shipment_id,document_id,relationship)
 select p_tenant_id,v_shipment_id,d.id,case when d.document_type='cargo_manifest' then 'manifest_reference' when app_private.document_is_multi_shipment_parent(p_tenant_id,d.id) then 'master_bill_parent' else 'supporting' end
 from public.documents d where d.tenant_id=p_tenant_id and d.id=any(v_doc_ids);
 for v_conflict in select value from jsonb_array_elements(v_proposal.conflicts) loop v_field:=v_conflict->>'field_name';v_severity:=case when v_conflict->>'severity'='blocker' then 'blocker' when v_conflict->>'severity'='warning' then 'warning' else 'info' end;v_candidates:=v_conflict->'candidate_values';if v_field is not null and jsonb_typeof(v_candidates)='array' and jsonb_array_length(v_candidates)>1 then insert into public.conflicts(tenant_id,shipment_id,revision_number,field_name,severity,candidate_values,status,details) values(p_tenant_id,v_shipment_id,1,v_field,v_severity,v_candidates,'open',coalesce(v_conflict->'details','{}'::jsonb));v_conflict_count:=v_conflict_count+1;end if;end loop;
 v_next:=v_proposal.lifecycle_version+1;update public.shipment_reconciliation_proposals set status='accepted',accepted_by=p_actor_user_id,accepted_at=now(),shipment_id=v_shipment_id,lifecycle_version=v_next where id=p_proposal_id and tenant_id=p_tenant_id and status='pending_review';if not found then raise exception 'RECONCILIATION_PROPOSAL_STATE_CONFLICT' using errcode='40001';end if;
 insert into public.reconciliation_proposal_lifecycle_events(tenant_id,proposal_id,event_type,from_status,to_status,actor_user_id,lifecycle_version,metadata) values(p_tenant_id,p_proposal_id,'accepted','pending_review','accepted',p_actor_user_id,v_next,jsonb_build_object('shipment_id',v_shipment_id,'document_count',cardinality(v_doc_ids),'conflict_count',v_conflict_count));
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(p_tenant_id,p_actor_user_id,'user','reconciliation.proposal_accepted','shipment_reconciliation_proposal',p_proposal_id,jsonb_build_object('shipment_id',v_shipment_id,'document_count',cardinality(v_doc_ids),'conflict_count',v_conflict_count,'proposal_hash',v_proposal.proposal_hash,'lifecycle_version',v_next));
 return jsonb_build_object('proposal_id',p_proposal_id,'shipment_id',v_shipment_id,'document_count',cardinality(v_doc_ids),'conflict_count',v_conflict_count,'revision_number',1,'lifecycle_version',v_next);
end;$function$;
revoke all on function public.review_create_reconciliation_proposals(uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.review_accept_reconciliation_proposal(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.review_create_reconciliation_proposals(uuid,uuid,jsonb) to service_role;
grant execute on function public.review_accept_reconciliation_proposal(uuid,uuid,uuid) to service_role;

-- Atomic exception creation and lifecycle transitions (Phase 70).
create or replace function public.create_operational_exception(
 p_tenant_id uuid,p_actor_user_id uuid,p_exception_type text,p_severity text,p_reason_code text,p_description text,
 p_shipment_id uuid default null,p_intake_receipt_id uuid default null,p_document_id uuid default null,p_owner_user_id uuid default null,p_due_at timestamptz default null
) returns uuid language plpgsql security definer set search_path='' as $function$
declare v_id uuid;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'shipments.review') then raise exception 'EXCEPTION_CREATE_PERMISSION_REQUIRED' using errcode='42501';end if;
 if p_exception_type is null or p_exception_type !~ '^[a-z][a-z0-9_.-]{1,79}$' or p_severity not in ('info','warning','high','critical')
  or p_reason_code is null or p_reason_code !~ '^[A-Z0-9_]{2,80}$' or p_description is null or length(trim(p_description)) not between 1 and 4000
  or num_nonnulls(p_shipment_id,p_intake_receipt_id,p_document_id)<1 then raise exception 'INVALID_OPERATIONAL_EXCEPTION' using errcode='22023';end if;
 if p_owner_user_id is not null and not exists(select 1 from public.tenant_memberships m where m.tenant_id=p_tenant_id and m.user_id=p_owner_user_id and m.status='active') then raise exception 'EXCEPTION_OWNER_NOT_ACTIVE_MEMBER' using errcode='22023';end if;
 insert into public.operational_exceptions(tenant_id,shipment_id,intake_receipt_id,document_id,exception_type,severity,owner_user_id,reason_code,description,due_at,created_by)
 values(p_tenant_id,p_shipment_id,p_intake_receipt_id,p_document_id,p_exception_type,p_severity,p_owner_user_id,p_reason_code,trim(p_description),p_due_at,p_actor_user_id) returning id into v_id;
 insert into public.operational_exception_events(tenant_id,exception_id,from_status,to_status,actor_user_id,reason)
 values(p_tenant_id,v_id,null,'open',p_actor_user_id,'Exception created');
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','exception.created','operational_exception',v_id,jsonb_build_object('type',p_exception_type,'severity',p_severity,'reason_code',p_reason_code));
 return v_id;
end;$function$;

create or replace function public.transition_operational_exception(
 p_tenant_id uuid,p_exception_id uuid,p_actor_user_id uuid,p_to_status text,p_reason text,p_assignee_user_id uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v public.operational_exceptions%rowtype; v_allowed boolean:=false;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'shipments.review') then raise exception 'EXCEPTION_TRANSITION_PERMISSION_REQUIRED' using errcode='42501';end if;
 if p_to_status not in ('open','assigned','waiting_customer','waiting_internal','resolved','closed') or p_reason is null or length(trim(p_reason)) not between 3 and 1000 then raise exception 'INVALID_EXCEPTION_TRANSITION' using errcode='22023';end if;
 select * into v from public.operational_exceptions where tenant_id=p_tenant_id and id=p_exception_id for update;
 if not found then raise exception 'OPERATIONAL_EXCEPTION_NOT_FOUND' using errcode='P0002';end if;
 v_allowed:=case v.status when 'open' then p_to_status in ('assigned','waiting_customer','waiting_internal','resolved') when 'assigned' then p_to_status in ('open','waiting_customer','waiting_internal','resolved') when 'waiting_customer' then p_to_status in ('assigned','resolved','open') when 'waiting_internal' then p_to_status in ('assigned','resolved','open') when 'resolved' then p_to_status in ('open','closed') else false end;
 if not v_allowed then raise exception 'EXCEPTION_TRANSITION_NOT_ALLOWED' using errcode='22023';end if;
 if p_to_status='assigned' and p_assignee_user_id is null then raise exception 'EXCEPTION_ASSIGNEE_REQUIRED' using errcode='22023';end if;
 if p_assignee_user_id is not null and not exists(select 1 from public.tenant_memberships m where m.tenant_id=p_tenant_id and m.user_id=p_assignee_user_id and m.status='active') then raise exception 'EXCEPTION_OWNER_NOT_ACTIVE_MEMBER' using errcode='22023';end if;
 update public.operational_exceptions set status=p_to_status,owner_user_id=coalesce(p_assignee_user_id,owner_user_id),updated_at=now(),resolved_at=case when p_to_status='resolved' then now() when p_to_status='open' then null else resolved_at end where tenant_id=p_tenant_id and id=p_exception_id;
 insert into public.operational_exception_events(tenant_id,exception_id,from_status,to_status,actor_user_id,reason)
 values(p_tenant_id,p_exception_id,v.status,p_to_status,p_actor_user_id,trim(p_reason));
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,p_actor_user_id,'user','exception.transitioned','operational_exception',p_exception_id,trim(p_reason),jsonb_build_object('from',v.status,'to',p_to_status,'assignee',p_assignee_user_id));
 return jsonb_build_object('id',p_exception_id,'from_status',v.status,'status',p_to_status,'updated_at',now());
end;$function$;
revoke all on function public.create_operational_exception(uuid,uuid,text,text,text,text,uuid,uuid,uuid,uuid,timestamptz) from public,anon,authenticated;
revoke all on function public.transition_operational_exception(uuid,uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.create_operational_exception(uuid,uuid,text,text,text,text,uuid,uuid,uuid,uuid,timestamptz) to service_role;
grant execute on function public.transition_operational_exception(uuid,uuid,uuid,text,text,uuid) to service_role;

create or replace function public.release_clean_document_version(p_tenant_id uuid,p_scan_id uuid,p_actor_user_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v public.document_security_scans%rowtype;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'shipments.review') then raise exception 'DOCUMENT_RELEASE_PERMISSION_REQUIRED' using errcode='42501';end if;
 if p_reason is null or length(trim(p_reason)) not between 3 and 1000 then raise exception 'DOCUMENT_RELEASE_REASON_REQUIRED' using errcode='22023';end if;
 select * into v from public.document_security_scans where tenant_id=p_tenant_id and id=p_scan_id for update;
 if not found then raise exception 'DOCUMENT_SCAN_NOT_FOUND' using errcode='P0002';end if;
 if v.scan_status<>'clean' then raise exception 'DOCUMENT_SCAN_NOT_CLEAN' using errcode='55000';end if;
 if not exists(select 1 from public.document_versions dv where dv.tenant_id=p_tenant_id and dv.document_id=v.document_id and dv.id=v.document_version_id and dv.sha256_hex=v.sha256_hex) then raise exception 'DOCUMENT_SCAN_SOURCE_HASH_MISMATCH' using errcode='55000';end if;
 if v.released_at is not null then raise exception 'DOCUMENT_ALREADY_RELEASED' using errcode='55000';end if;
 update public.document_security_scans set released_at=now(),released_by=p_actor_user_id,released_actor_kind='user' where tenant_id=p_tenant_id and id=p_scan_id;
 insert into public.document_security_scan_events(tenant_id,scan_id,event_type,actor_user_id,reason) values(p_tenant_id,p_scan_id,'released',p_actor_user_id,trim(p_reason));
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata) values(p_tenant_id,p_actor_user_id,'user','document.released_from_quarantine','document_security_scan',p_scan_id,trim(p_reason),jsonb_build_object('document_id',v.document_id,'document_version_id',v.document_version_id,'sha256',v.sha256_hex));
 return jsonb_build_object('scan_id',p_scan_id,'released',true,'released_at',now());
end;$function$;
revoke all on function public.release_clean_document_version(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.release_clean_document_version(uuid,uuid,uuid,text) to service_role;

create or replace function public.release_clean_document_version_system(p_tenant_id uuid,p_scan_id uuid)
returns boolean language plpgsql security definer set search_path='' as $function$
declare v public.document_security_scans%rowtype;
begin
 select * into v from public.document_security_scans where tenant_id=p_tenant_id and id=p_scan_id for update;
 if not found or v.scan_status<>'clean' then return false;end if;
 if not exists(select 1 from public.document_versions dv where dv.tenant_id=p_tenant_id and dv.document_id=v.document_id and dv.id=v.document_version_id and dv.sha256_hex=v.sha256_hex) then raise exception 'DOCUMENT_SCAN_SOURCE_HASH_MISMATCH' using errcode='55000';end if;
 if v.released_at is not null then return true;end if;
 update public.document_security_scans set released_at=now(),released_actor_kind='system' where tenant_id=p_tenant_id and id=p_scan_id;
 insert into public.document_security_scan_events(tenant_id,scan_id,event_type,reason,metadata)
 values(p_tenant_id,p_scan_id,'released','Automated release after a clean malware scan',jsonb_build_object('release_actor_kind','system'));
 insert into public.audit_events(tenant_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,'system','document.released_from_quarantine','document_security_scan',p_scan_id,'Automated release after a clean malware scan',jsonb_build_object('document_id',v.document_id,'document_version_id',v.document_version_id,'sha256',v.sha256_hex));
 return true;
end;$function$;
revoke all on function public.release_clean_document_version_system(uuid,uuid) from public,anon,authenticated;
grant execute on function public.release_clean_document_version_system(uuid,uuid) to service_role;

create or replace function public.review_save_notification_reminder_policy(
 p_tenant_id uuid,p_actor_user_id uuid,p_enabled boolean,p_interval_hours integer,p_max_reminders integer
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v public.notification_reminder_policies%rowtype;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'integrations.manage') then raise exception 'INTEGRATION_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501';end if;
 if p_enabled is null or p_interval_hours is null or p_interval_hours not between 1 and 720 or p_max_reminders is null or p_max_reminders not between 0 and 20 then raise exception 'INVALID_NOTIFICATION_REMINDER_POLICY' using errcode='22023';end if;
 insert into public.notification_reminder_policies(tenant_id,event_type,enabled,interval_hours,max_reminders,created_by,updated_at)
 values(p_tenant_id,'shipment.missing_information_requested',p_enabled,p_interval_hours,p_max_reminders,p_actor_user_id,now())
 on conflict(tenant_id,event_type) do update set enabled=excluded.enabled,interval_hours=excluded.interval_hours,max_reminders=excluded.max_reminders,created_by=excluded.created_by,updated_at=now()
 returning * into v;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','notification.reminder_policy_saved','notification_reminder_policy',v.id,jsonb_build_object('enabled',v.enabled,'interval_hours',v.interval_hours,'max_reminders',v.max_reminders));
 return jsonb_build_object('enabled',v.enabled,'interval_hours',v.interval_hours,'max_reminders',v.max_reminders,'updated_at',v.updated_at);
end;$function$;
revoke all on function public.review_save_notification_reminder_policy(uuid,uuid,boolean,integer,integer) from public,anon,authenticated;
grant execute on function public.review_save_notification_reminder_policy(uuid,uuid,boolean,integer,integer) to service_role;

alter table public.bills_of_lading add column source_document_id uuid;
alter table public.bills_of_lading add constraint bills_of_lading_source_document_fk foreign key(tenant_id,source_document_id) references public.documents(tenant_id,id) on delete restrict;
alter table public.bills_of_lading add constraint bills_of_lading_shipment_type_number_uq unique(tenant_id,shipment_id,bill_type,normalized_number);

create or replace function public.sync_shipment_bills_of_lading(p_tenant_id uuid,p_shipment_id uuid,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_doc record;v_type text;v_master text;v_house text;v_parent text;v_generic text;v_norm text;v_parent_norm text;v_master_id uuid;v_bill_id uuid;v_count_master integer:=0;v_count_house integer:=0;v_inserted integer:=0;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'shipment.approve') then raise exception 'SHIPMENT_APPROVAL_PERMISSION_REQUIRED' using errcode='42501';end if;
 perform 1 from public.shipments where tenant_id=p_tenant_id and id=p_shipment_id for update;
 if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002';end if;
 for v_doc in select d.id from public.shipment_documents sd join public.documents d on d.tenant_id=sd.tenant_id and d.id=sd.document_id where sd.tenant_id=p_tenant_id and sd.shipment_id=p_shipment_id order by d.id loop
  select max(f.value_json #>> '{}') filter(where f.field_name='bill_of_lading_type'),
         max(f.value_json #>> '{}') filter(where f.field_name='master_bill_number'),
         max(f.value_json #>> '{}') filter(where f.field_name='house_bill_number'),
         max(f.value_json #>> '{}') filter(where f.field_name='parent_master_bill_number'),
         max(f.value_json #>> '{}') filter(where f.field_name='bill_of_lading_number')
   into v_type,v_master,v_house,v_parent,v_generic
   from public.documents d join public.document_versions dv on dv.tenant_id=d.tenant_id and dv.document_id=d.id and dv.version_number=d.current_version
   join public.document_processing_runs r on r.tenant_id=d.tenant_id and r.document_id=d.id and r.document_version_id=dv.id
   join public.extracted_fields f on f.tenant_id=r.tenant_id and f.processing_run_id=r.id
   where d.tenant_id=p_tenant_id and d.id=v_doc.id and r.run_number=(select max(r2.run_number) from public.document_processing_runs r2 where r2.tenant_id=r.tenant_id and r2.document_id=r.document_id and r2.document_version_id=r.document_version_id)
     and f.field_state='present' and f.candidate_index=1 and f.field_name in ('bill_of_lading_type','master_bill_number','house_bill_number','parent_master_bill_number','bill_of_lading_number');
  v_type:=lower(coalesce(v_type,''));
  if v_type='master' or (v_type='' and v_master is not null and v_house is null) then
   v_norm:=regexp_replace(upper(coalesce(v_master,v_generic,'')),'[^A-Z0-9]','','g');
   if v_norm<>'' then
    insert into public.bills_of_lading(tenant_id,shipment_id,bill_type,source_number,normalized_number,source_document_id) values(p_tenant_id,p_shipment_id,'MASTER',coalesce(v_master,v_generic),v_norm,v_doc.id) on conflict(tenant_id,shipment_id,bill_type,normalized_number) do nothing;
    get diagnostics v_inserted=row_count;v_count_master:=v_count_master+1;
    if v_inserted>0 then select id into v_bill_id from public.bills_of_lading where tenant_id=p_tenant_id and shipment_id=p_shipment_id and bill_type='MASTER' and normalized_number=v_norm;insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(p_tenant_id,p_actor_user_id,'user','shipment.master_bill_linked','bill_of_lading',v_bill_id,jsonb_build_object('shipment_id',p_shipment_id,'source_document_id',v_doc.id,'normalized_number',v_norm));end if;
   end if;
  elsif v_type='house' or v_house is not null then
   v_norm:=regexp_replace(upper(coalesce(v_house,v_generic,'')),'[^A-Z0-9]','','g');
   v_parent_norm:=regexp_replace(upper(coalesce(v_parent,v_master,'')),'[^A-Z0-9]','','g');
   if v_norm='' then raise exception 'HOUSE_BILL_NUMBER_MISSING' using errcode='55000';end if;
   if v_parent_norm='' then raise exception 'HOUSE_BILL_MASTER_NUMBER_MISSING' using errcode='55000';end if;
   select id into v_master_id from public.bills_of_lading where tenant_id=p_tenant_id and shipment_id=p_shipment_id and bill_type='MASTER' and normalized_number=v_parent_norm limit 1;
   if v_master_id is null then raise exception 'HOUSE_BILL_MASTER_PARENT_NOT_FOUND' using errcode='55000';end if;
   insert into public.bills_of_lading(tenant_id,shipment_id,bill_type,source_number,normalized_number,parent_master_id,source_document_id) values(p_tenant_id,p_shipment_id,'HOUSE',coalesce(v_house,v_generic),v_norm,v_master_id,v_doc.id) on conflict(tenant_id,shipment_id,bill_type,normalized_number) do nothing;
   get diagnostics v_inserted=row_count;v_count_house:=v_count_house+1;
   if v_inserted>0 then select id into v_bill_id from public.bills_of_lading where tenant_id=p_tenant_id and shipment_id=p_shipment_id and bill_type='HOUSE' and normalized_number=v_norm;insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(p_tenant_id,p_actor_user_id,'user','shipment.house_bill_linked','bill_of_lading',v_bill_id,jsonb_build_object('shipment_id',p_shipment_id,'source_document_id',v_doc.id,'normalized_number',v_norm,'parent_master_id',v_master_id));end if;
  end if;
 end loop;
 return jsonb_build_object('master_bills_seen',v_count_master,'house_bills_seen',v_count_house);
end;$function$;
revoke all on function public.sync_shipment_bills_of_lading(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.sync_shipment_bills_of_lading(uuid,uuid,uuid) to service_role;

create or replace function public.review_approve_shipment(p_tenant_id uuid,p_shipment_id uuid,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_shipment public.shipments%rowtype;v_revision public.shipment_revisions%rowtype;v_validation public.validation_runs%rowtype;v_approval_id uuid;v_bol jsonb;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'shipment.approve') then raise exception 'SHIPMENT_APPROVAL_PERMISSION_REQUIRED' using errcode='42501';end if;
 select * into v_shipment from public.shipments where id=p_shipment_id and tenant_id=p_tenant_id for update;
 if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002';end if;
 if v_shipment.state='approved' then select id into v_approval_id from public.approvals where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=v_shipment.current_revision limit 1;if v_approval_id is not null then v_bol:=public.sync_shipment_bills_of_lading(p_tenant_id,p_shipment_id,p_actor_user_id);return jsonb_build_object('approval_id',v_approval_id,'shipment_id',p_shipment_id,'revision_number',v_shipment.current_revision,'already_approved',true,'bill_of_lading_hierarchy',v_bol);end if;end if;
 if v_shipment.state<>'ready_for_approval' then raise exception 'SHIPMENT_NOT_READY_FOR_APPROVAL' using errcode='55000';end if;
 select * into v_revision from public.shipment_revisions where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=v_shipment.current_revision;
 if not found then raise exception 'CURRENT_SHIPMENT_REVISION_MISSING' using errcode='55000';end if;
 select * into v_validation from public.validation_runs where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=v_shipment.current_revision order by created_at desc limit 1;
 if not found then raise exception 'CURRENT_REVISION_NOT_VALIDATED' using errcode='55000';end if;
 if exists(select 1 from public.validation_issues where tenant_id=p_tenant_id and validation_run_id=v_validation.id and severity='blocker' and resolved_at is null) then raise exception 'UNRESOLVED_VALIDATION_BLOCKERS' using errcode='55000';end if;
 if exists(select 1 from public.conflicts where tenant_id=p_tenant_id and shipment_id=p_shipment_id and severity='blocker' and status='open') then raise exception 'UNRESOLVED_SHIPMENT_CONFLICTS' using errcode='55000';end if;
 v_bol:=public.sync_shipment_bills_of_lading(p_tenant_id,p_shipment_id,p_actor_user_id);
 select id into v_approval_id from public.approvals where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=v_shipment.current_revision limit 1;
 if v_approval_id is null then insert into public.approvals(tenant_id,shipment_id,revision_number,revision_hash,profile_id,profile_version,validation_run_id,actor_user_id) values(p_tenant_id,p_shipment_id,v_shipment.current_revision,v_revision.revision_hash,null,1,v_validation.id,p_actor_user_id) returning id into v_approval_id;end if;
 update public.shipments set state='approved',updated_at=now() where id=p_shipment_id and tenant_id=p_tenant_id;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,before_hash,after_hash,metadata) values(p_tenant_id,p_actor_user_id,'user','shipment.approved','shipment',p_shipment_id,v_revision.revision_hash,v_revision.revision_hash,jsonb_build_object('approval_id',v_approval_id,'revision_number',v_shipment.current_revision,'validation_run_id',v_validation.id,'bill_of_lading_hierarchy',v_bol));
 return jsonb_build_object('approval_id',v_approval_id,'shipment_id',p_shipment_id,'revision_number',v_shipment.current_revision,'revision_hash',v_revision.revision_hash,'bill_of_lading_hierarchy',v_bol);
end;$function$;
revoke all on function public.review_approve_shipment(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.review_approve_shipment(uuid,uuid,uuid) to service_role;

create or replace function public.review_reject_or_return_shipment(
 p_tenant_id uuid,p_shipment_id uuid,p_actor_user_id uuid,p_expected_revision integer,p_decision text,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_state text;v_revision integer;v_hash text;v_new_state text;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'shipment.approve') then raise exception 'SHIPMENT_APPROVAL_PERMISSION_REQUIRED' using errcode='42501';end if;
 if p_expected_revision is null or p_expected_revision<1 or p_decision not in ('rejected','returned_for_correction') or p_reason is null or length(trim(p_reason)) not between 3 and 2000 then raise exception 'INVALID_SHIPMENT_REVIEW_DECISION' using errcode='22023';end if;
 select state,current_revision into v_state,v_revision from public.shipments where tenant_id=p_tenant_id and id=p_shipment_id for update;
 if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002';end if;
 if v_state in ('approved','output_generated') then raise exception 'SHIPMENT_ALREADY_APPROVED' using errcode='55000';end if;
 if v_revision<>p_expected_revision then raise exception 'SHIPMENT_REVISION_CONFLICT' using errcode='40001';end if;
 select revision_hash into v_hash from public.shipment_revisions where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=v_revision;
 if v_hash is null then raise exception 'CURRENT_SHIPMENT_REVISION_MISSING' using errcode='55000';end if;
 v_new_state:=case when p_decision='rejected' then 'exception' else 'needs_review' end;
 insert into public.review_decision_history(tenant_id,shipment_id,revision_number,decision,actor_user_id,reason,revision_hash)
 values(p_tenant_id,p_shipment_id,v_revision,p_decision,p_actor_user_id,trim(p_reason),v_hash);
 update public.shipments set state=v_new_state,updated_at=now() where tenant_id=p_tenant_id and id=p_shipment_id;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,before_hash,after_hash,metadata)
 values(p_tenant_id,p_actor_user_id,'user','shipment.'||p_decision,'shipment',p_shipment_id,trim(p_reason),v_hash,v_hash,jsonb_build_object('revision',v_revision,'previous_state',v_state,'new_state',v_new_state));
 return jsonb_build_object('shipment_id',p_shipment_id,'decision',p_decision,'state',v_new_state,'revision',v_revision,'revision_hash',v_hash);
end;$function$;
revoke all on function public.review_reject_or_return_shipment(uuid,uuid,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.review_reject_or_return_shipment(uuid,uuid,uuid,integer,text,text) to service_role;

create or replace function public.create_document_quarantine_exception(p_tenant_id uuid,p_document_id uuid,p_scan_id uuid,p_reason_code text,p_severity text,p_description text)
returns uuid language plpgsql security definer set search_path='' as $function$
declare v_id uuid;v_scan public.document_security_scans%rowtype;
begin
 if p_reason_code not in ('MALWARE_DETECTED','SCANNER_ERROR','SCAN_UNSUPPORTED') or p_severity not in ('high','critical') or p_description is null or length(trim(p_description)) not between 1 and 4000 then raise exception 'INVALID_DOCUMENT_QUARANTINE_EXCEPTION' using errcode='22023';end if;
 select * into v_scan from public.document_security_scans where tenant_id=p_tenant_id and id=p_scan_id and document_id=p_document_id for update;
 if not found or v_scan.scan_status='clean' then raise exception 'DOCUMENT_QUARANTINE_SCAN_INVALID' using errcode='55000';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant_id::text||':document-quarantine:'||p_document_id::text,0));
 select id into v_id from public.operational_exceptions where tenant_id=p_tenant_id and document_id=p_document_id and exception_type='document_quarantined' and status not in ('resolved','closed') order by created_at desc limit 1;
 if v_id is not null then return v_id;end if;
 insert into public.operational_exceptions(tenant_id,document_id,exception_type,status,severity,reason_code,description,created_by)
 values(p_tenant_id,p_document_id,'document_quarantined','open',p_severity,p_reason_code,trim(p_description),null) returning id into v_id;
 insert into public.operational_exception_events(tenant_id,exception_id,from_status,to_status,actor_user_id,reason,metadata)
 values(p_tenant_id,v_id,null,'open',null,'System created quarantine exception',jsonb_build_object('scan_id',p_scan_id,'scan_status',v_scan.scan_status));
 insert into public.audit_events(tenant_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,'system','document.quarantined','operational_exception',v_id,'File was quarantined by the document security scanner',jsonb_build_object('document_id',p_document_id,'scan_id',p_scan_id,'scan_status',v_scan.scan_status));
 return v_id;
end;$function$;
revoke all on function public.create_document_quarantine_exception(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.create_document_quarantine_exception(uuid,uuid,uuid,text,text,text) to service_role;

-- All new tenant records use the same active-member read boundary; writes remain server/RPC mediated.
do $$ declare t text; begin
 foreach t in array array['shipment_identity_aliases','field_provenance_records','extraction_calibration_evaluations','document_security_scans','document_security_scan_events','intake_receipts','job_attempt_history','review_decision_history','operational_exceptions','operational_exception_events','notification_delivery_attempts','notification_reminder_state'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy %I on public.%I for select to authenticated using (app_private.is_active_tenant_member(tenant_id))',t||'_member_read',t);
  execute format('grant select on public.%I to authenticated',t);
 end loop;
end $$;
-- Hide internal provenance, scan, retry and delivery telemetry from ordinary operational users.
DO $$ DECLARE t text; BEGIN
 foreach t in array array['field_provenance_records','extraction_calibration_evaluations','document_security_scans','document_security_scan_events','intake_receipts','job_attempt_history','review_decision_history','operational_exception_events','notification_delivery_attempts','notification_reminder_state','shipment_identity_aliases'] loop
  execute format('drop policy if exists %I on public.%I',t||'_member_read',t);
 end loop;
END $$;
create policy field_provenance_audit_read on public.field_provenance_records for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'audit.read'));
create policy extraction_calibration_manager_read on public.extraction_calibration_evaluations for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'validation.manage_profile'));
create policy document_security_review_read on public.document_security_scans for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'audit.read') or app_private.has_tenant_permission((select auth.uid()),tenant_id,'shipments.review'));
create policy document_security_events_audit_read on public.document_security_scan_events for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'audit.read'));
create policy intake_receipts_audit_read on public.intake_receipts for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'audit.read'));
create policy job_attempt_history_audit_read on public.job_attempt_history for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'audit.read'));
create policy review_decision_history_audit_read on public.review_decision_history for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'audit.read'));
create policy operational_exception_events_audit_read on public.operational_exception_events for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'audit.read'));
create policy notification_delivery_attempts_audit_read on public.notification_delivery_attempts for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'audit.read') or app_private.has_tenant_permission((select auth.uid()),tenant_id,'integrations.manage'));
create policy notification_reminder_state_audit_read on public.notification_reminder_state for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'audit.read') or app_private.has_tenant_permission((select auth.uid()),tenant_id,'integrations.manage'));
create policy shipment_identity_aliases_review_read on public.shipment_identity_aliases for select to authenticated using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'shipments.read'));
alter table public.notification_reminder_policies enable row level security;
create policy notification_reminder_policies_manager_read on public.notification_reminder_policies for select to authenticated
 using (app_private.has_tenant_permission((select auth.uid()),tenant_id,'integrations.manage'));
grant select on public.notification_reminder_policies to authenticated;

-- Append-only evidence and decision history. No ordinary delete/update path.
do $$ declare t text; begin
 foreach t in array array['field_provenance_records','extraction_calibration_evaluations','document_security_scan_events','job_attempt_history','review_decision_history','operational_exception_events','notification_delivery_attempts'] loop
  execute format('create trigger %I before update or delete on public.%I for each row execute function app_private.reject_immutable_record_mutation()',t||'_immutable',t);
 end loop;
end $$;
commit;
