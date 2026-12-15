-- Phase 57: persist immutable reconciliation inputs and reject stale proposals atomically.
begin;
alter table public.shipment_reconciliation_proposals add column if not exists source_snapshot jsonb not null default '{}'::jsonb;
alter table public.shipment_reconciliation_proposals add constraint reconciliation_proposal_source_snapshot_object_check check(jsonb_typeof(source_snapshot)='object');

create or replace function app_private.prevent_reconciliation_source_snapshot_mutation()
returns trigger language plpgsql set search_path='' as $function$
begin
 if new.source_snapshot is distinct from old.source_snapshot then
  raise exception 'RECONCILIATION_SOURCE_SNAPSHOT_IMMUTABLE' using errcode='55000';
 end if;
 return new;
end;$function$;
revoke all on function app_private.prevent_reconciliation_source_snapshot_mutation() from public,anon,authenticated;
create trigger reconciliation_source_snapshot_immutable before update of source_snapshot on public.shipment_reconciliation_proposals for each row execute function app_private.prevent_reconciliation_source_snapshot_mutation();

-- Document-version changes and new processing attempts take the same per-document lock.
create or replace function app_private.lock_reconciliation_source_document()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_tenant_id uuid;v_document_id uuid;
begin
 if tg_table_name='documents' then
  if new.current_version is distinct from old.current_version then
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.tenant_id::text||':'||new.id::text,0));
  end if;
 else
  if tg_op='INSERT' then v_tenant_id:=new.tenant_id;v_document_id:=new.document_id;
  else v_tenant_id:=new.tenant_id;v_document_id:=new.document_id;end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_tenant_id::text||':'||v_document_id::text,0));
 end if;
 return new;
end;$function$;
revoke all on function app_private.lock_reconciliation_source_document() from public,anon,authenticated;
create trigger documents_reconciliation_source_lock before update of current_version on public.documents for each row execute function app_private.lock_reconciliation_source_document();
create trigger processing_runs_reconciliation_source_lock before insert on public.document_processing_runs for each row execute function app_private.lock_reconciliation_source_document();

-- Snapshot comparison runs inside the same transaction as proposal acceptance.
-- It compares document versions, latest processing attempts, all extraction fields,
-- and evidence records. Any changed, missing, or newly-added source data fails closed.
create or replace function app_private.reconciliation_source_snapshot_is_current(p_tenant_id uuid,p_snapshot jsonb,p_expected_document_ids uuid[])
returns boolean language plpgsql volatile security definer set search_path='' as $function$
declare v_item jsonb;v_doc_id uuid;v_version integer;v_run_id uuid;v_run_version_id uuid;v_run_number integer;v_run_status text;v_fields jsonb;v_evidence jsonb;
begin
 if jsonb_typeof(p_snapshot) is distinct from 'object' or p_snapshot->>'version'<>'1' or jsonb_typeof(p_snapshot->'documents') is distinct from 'array' then return false;end if;
 if jsonb_array_length(p_snapshot->'documents') not between 2 and 100 or jsonb_array_length(p_snapshot->'documents')<>cardinality(p_expected_document_ids) then return false;end if;
 if (select count(distinct (x.doc->>'document_id')) from jsonb_array_elements(p_snapshot->'documents') as x(doc))<>cardinality(p_expected_document_ids) then return false;end if;
 for v_item in select value from jsonb_array_elements(p_snapshot->'documents') loop
  begin v_doc_id:=(v_item->>'document_id')::uuid; exception when others then return false; end;
  if not (v_doc_id=any(p_expected_document_ids)) then return false;end if;
  -- Lock the document row first, matching the version-update trigger's lock order.
  select d.current_version into v_version from public.documents d where d.tenant_id=p_tenant_id and d.id=v_doc_id for update;
  if not found then return false;end if;
  -- New processing-run inserts take this same transaction-scoped lock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant_id::text||':'||v_doc_id::text,0));
  if v_version is distinct from (v_item->>'document_version')::integer then return false;end if;
  select r.id,r.document_version_id,r.run_number,r.status into v_run_id,v_run_version_id,v_run_number,v_run_status
   from public.document_processing_runs r where r.tenant_id=p_tenant_id and r.document_id=v_doc_id order by r.run_number desc limit 1;
  if not found or v_run_id is distinct from (v_item->>'processing_run_id')::uuid or v_run_version_id is distinct from (v_item->>'document_version_id')::uuid or v_run_number is distinct from (v_item->>'run_number')::integer or v_run_status not in ('succeeded','needs_review') or v_run_status is distinct from v_item->>'run_status' then return false;end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'field_name',f.field_name,'candidate_index',f.candidate_index,'value_json',f.value_json,'field_state',f.field_state,'review_required',f.review_required,'ocr_confidence',f.ocr_confidence,'extraction_confidence',f.extraction_confidence,'confidence_status',f.confidence_status,'calibration_version',f.calibration_version,'reason_codes',f.reason_codes,'validation_status',f.validation_status,'conflict_status',f.conflict_status,'risk_level',f.risk_level) order by f.field_name collate pg_catalog."C",f.candidate_index,f.id),'[]'::jsonb)
   into v_fields from public.extracted_fields f where f.tenant_id=p_tenant_id and f.processing_run_id=v_run_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'extracted_field_id',e.extracted_field_id,'page_number',e.page_number,'source_text',e.source_text,'evidence_kind',e.evidence_kind,'bounding_box',e.bounding_box,'table_reference',e.table_reference) order by e.extracted_field_id,e.page_number nulls first,e.id),'[]'::jsonb)
   into v_evidence from public.field_evidence e join public.extracted_fields f on f.tenant_id=e.tenant_id and f.id=e.extracted_field_id where e.tenant_id=p_tenant_id and f.processing_run_id=v_run_id;
  if v_fields is distinct from v_item->'fields' or v_evidence is distinct from v_item->'evidence' then return false;end if;
 end loop;
 return true;
exception when others then return false;
end;$function$;
revoke all on function app_private.reconciliation_source_snapshot_is_current(uuid,jsonb,uuid[]) from public,anon,authenticated;
grant execute on function app_private.reconciliation_source_snapshot_is_current(uuid,jsonb,uuid[]) to service_role;

create or replace function public.review_create_reconciliation_proposals(p_tenant_id uuid,p_actor_user_id uuid,p_proposals jsonb) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_proposal jsonb;v_doc text;v_doc_ids uuid[];v_count integer;v_id uuid;v_created integer:=0;v_existing integer:=0;v_results jsonb:='[]'::jsonb;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'reconciliation.run') then raise exception 'RECONCILIATION_RUN_PERMISSION_REQUIRED' using errcode='42501';end if;
 if jsonb_typeof(p_proposals) is distinct from 'array' or jsonb_array_length(p_proposals)>100 then raise exception 'INVALID_RECONCILIATION_PROPOSALS' using errcode='22023';end if;
 for v_proposal in select value from jsonb_array_elements(p_proposals) loop
  if jsonb_typeof(v_proposal->'document_ids') is distinct from 'array' or jsonb_array_length(v_proposal->'document_ids') not between 2 and 100 or coalesce(v_proposal->>'proposal_hash','') !~ '^[a-f0-9]{64}$' or jsonb_typeof(v_proposal->'matched_identifiers') is distinct from 'array' or jsonb_typeof(v_proposal->'conflicts') is distinct from 'array' or jsonb_typeof(v_proposal->'source_snapshot') is distinct from 'object' or (v_proposal->'source_snapshot'->>'version')<>'1' or jsonb_typeof(v_proposal->'source_snapshot'->'documents') is distinct from 'array' then raise exception 'INVALID_RECONCILIATION_PROPOSAL' using errcode='22023';end if;
  v_doc_ids:=array[]::uuid[];for v_doc in select jsonb_array_elements_text(v_proposal->'document_ids') loop if v_doc !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'INVALID_RECONCILIATION_DOCUMENT_ID' using errcode='22023';end if;v_doc_ids:=array_append(v_doc_ids,v_doc::uuid);end loop;
  if cardinality(v_doc_ids)<>(select count(distinct x) from unnest(v_doc_ids) x) or jsonb_array_length(v_proposal->'source_snapshot'->'documents')<>cardinality(v_doc_ids) then raise exception 'DUPLICATE_RECONCILIATION_DOCUMENT_ID' using errcode='22023';end if;
  select count(distinct id) into v_count from public.documents where tenant_id=p_tenant_id and id=any(v_doc_ids);if v_count<>cardinality(v_doc_ids) then raise exception 'RECONCILIATION_DOCUMENT_NOT_FOUND' using errcode='P0002';end if;
  if exists(select 1 from public.shipment_documents sd join public.documents d on d.tenant_id=sd.tenant_id and d.id=sd.document_id where sd.tenant_id=p_tenant_id and sd.document_id=any(v_doc_ids) and d.document_type<>'cargo_manifest') then raise exception 'RECONCILIATION_DOCUMENT_ALREADY_LINKED' using errcode='40001';end if;
  if exists(select 1 from jsonb_array_elements(v_proposal->'source_snapshot'->'documents') as snap(doc) where not ((snap.doc->>'document_id')::uuid=any(v_doc_ids))) then raise exception 'INVALID_RECONCILIATION_SOURCE_SNAPSHOT' using errcode='22023';end if;
  insert into public.shipment_reconciliation_proposals(tenant_id,proposal_hash,matched_identifiers,conflicts,source_snapshot,created_by) values(p_tenant_id,v_proposal->>'proposal_hash',v_proposal->'matched_identifiers',v_proposal->'conflicts',v_proposal->'source_snapshot',p_actor_user_id) on conflict(tenant_id,proposal_hash) do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.shipment_reconciliation_proposals where tenant_id=p_tenant_id and proposal_hash=v_proposal->>'proposal_hash';v_existing:=v_existing+1;else insert into public.shipment_reconciliation_proposal_documents(tenant_id,proposal_id,document_id) select p_tenant_id,v_id,unnest(v_doc_ids);v_created:=v_created+1;end if;
  v_results:=v_results||jsonb_build_array(jsonb_build_object('proposal_id',v_id,'proposal_hash',v_proposal->>'proposal_hash'));
 end loop;return jsonb_build_object('created_count',v_created,'existing_count',v_existing,'proposals',v_results);
end;$function$;

create or replace function public.review_accept_reconciliation_proposal(p_tenant_id uuid,p_proposal_id uuid,p_actor_user_id uuid) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_proposal public.shipment_reconciliation_proposals%rowtype;v_doc_ids uuid[];v_doc uuid;v_doc_type text;v_shipment_id uuid;v_hash text;v_conflict jsonb;v_candidates jsonb;v_severity text;v_field text;v_conflict_count integer:=0;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'reconciliation.accept') then raise exception 'RECONCILIATION_ACCEPT_PERMISSION_REQUIRED' using errcode='42501';end if;
 select * into v_proposal from public.shipment_reconciliation_proposals where id=p_proposal_id and tenant_id=p_tenant_id for update;if not found then raise exception 'RECONCILIATION_PROPOSAL_NOT_FOUND' using errcode='P0002';end if;
 if v_proposal.status='accepted' and v_proposal.shipment_id is not null then return jsonb_build_object('proposal_id',p_proposal_id,'shipment_id',v_proposal.shipment_id,'already_accepted',true);end if;if v_proposal.status<>'pending_review' then raise exception 'RECONCILIATION_PROPOSAL_NOT_PENDING' using errcode='40001';end if;
 select array_agg(document_id order by document_id) into v_doc_ids from public.shipment_reconciliation_proposal_documents where tenant_id=p_tenant_id and proposal_id=p_proposal_id;if coalesce(cardinality(v_doc_ids),0) not between 2 and 100 then raise exception 'RECONCILIATION_PROPOSAL_DOCUMENT_COUNT_INVALID' using errcode='22023';end if;
 if not app_private.reconciliation_source_snapshot_is_current(p_tenant_id,v_proposal.source_snapshot,v_doc_ids) then raise exception 'RECONCILIATION_SOURCE_SNAPSHOT_STALE' using errcode='40001';end if;
 foreach v_doc in array v_doc_ids loop select document_type into v_doc_type from public.documents where tenant_id=p_tenant_id and id=v_doc;if v_doc_type<>'cargo_manifest' then perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant_id::text||':'||v_doc::text,0));end if;end loop;
 if exists(select 1 from public.shipment_documents sd join public.documents d on d.tenant_id=sd.tenant_id and d.id=sd.document_id where sd.tenant_id=p_tenant_id and sd.document_id=any(v_doc_ids) and d.document_type<>'cargo_manifest') then raise exception 'RECONCILIATION_DOCUMENT_ALREADY_LINKED' using errcode='40001';end if;
 v_shipment_id:=gen_random_uuid();insert into public.shipments(id,tenant_id,display_reference,state,current_revision) values(v_shipment_id,p_tenant_id,'RECON-'||upper(substr(replace(v_shipment_id::text,'-',''),1,12)),'needs_review',1);
 v_hash:=encode(extensions.digest(convert_to('{}'::jsonb::text,'UTF8'),'sha256'),'hex');insert into public.shipment_revisions(tenant_id,shipment_id,revision_number,revision_hash,canonical_data,created_by) values(p_tenant_id,v_shipment_id,1,v_hash,'{}'::jsonb,p_actor_user_id);
 insert into public.shipment_documents(tenant_id,shipment_id,document_id,relationship) select p_tenant_id,v_shipment_id,unnest(v_doc_ids),'supporting';
 for v_conflict in select value from jsonb_array_elements(v_proposal.conflicts) loop v_field:=v_conflict->>'field_name';v_severity:=case when v_conflict->>'severity'='blocker' then 'blocker' when v_conflict->>'severity'='warning' then 'warning' else 'info' end;v_candidates:=v_conflict->'candidate_values';if v_field is not null and jsonb_typeof(v_candidates)='array' and jsonb_array_length(v_candidates)>1 then insert into public.conflicts(tenant_id,shipment_id,revision_number,field_name,severity,candidate_values,status,details) values(p_tenant_id,v_shipment_id,1,v_field,v_severity,v_candidates,'open',coalesce(v_conflict->'details','{}'::jsonb));v_conflict_count:=v_conflict_count+1;end if;end loop;
 update public.shipment_reconciliation_proposals set status='accepted',accepted_by=p_actor_user_id,accepted_at=now(),shipment_id=v_shipment_id where id=p_proposal_id and tenant_id=p_tenant_id;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(p_tenant_id,p_actor_user_id,'user','reconciliation.proposal_accepted','shipment_reconciliation_proposal',p_proposal_id,jsonb_build_object('shipment_id',v_shipment_id,'document_count',cardinality(v_doc_ids),'conflict_count',v_conflict_count,'proposal_hash',v_proposal.proposal_hash));return jsonb_build_object('proposal_id',p_proposal_id,'shipment_id',v_shipment_id,'document_count',cardinality(v_doc_ids),'conflict_count',v_conflict_count,'revision_number',1);
end;$function$;
revoke all on function public.review_create_reconciliation_proposals(uuid,uuid,jsonb) from public,anon,authenticated;revoke all on function public.review_accept_reconciliation_proposal(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.review_create_reconciliation_proposals(uuid,uuid,jsonb) to service_role;grant execute on function public.review_accept_reconciliation_proposal(uuid,uuid,uuid) to service_role;

commit;
