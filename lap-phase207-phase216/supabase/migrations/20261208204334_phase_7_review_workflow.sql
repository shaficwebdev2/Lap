-- Phase 7 review workflow. This migration only adds privileged, permission-checked
-- RPCs over the existing foundation tables; it does not recreate any tables.

create or replace function public.review_record_field_decision(
  p_tenant_id uuid,
  p_shipment_id uuid,
  p_actor_user_id uuid,
  p_expected_revision integer,
  p_field_name text,
  p_value jsonb,
  p_decision_type text,
  p_reason text,
  p_source_document_version_id uuid default null,
  p_source_page_number integer default null,
  p_evidence_excerpt text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_shipment public.shipments%rowtype;
  v_current_data jsonb;
  v_next_data jsonb;
  v_next_revision integer;
  v_hash text;
begin
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'review.correct') then
    raise exception 'REVIEW_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_field_name is null or p_field_name !~ '^[a-z][a-z0-9_.]{0,127}$' then
    raise exception 'INVALID_FIELD_NAME' using errcode='22023';
  end if;
  if p_decision_type is null or p_decision_type not in ('manually_corrected','human_confirmed','later_supplied','not_applicable') then
    raise exception 'INVALID_DECISION_TYPE' using errcode='22023';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 1 and 2000 then
    raise exception 'DECISION_REASON_REQUIRED' using errcode='22023';
  end if;
  if p_source_page_number is not null and p_source_page_number < 1 then
    raise exception 'INVALID_SOURCE_PAGE' using errcode='22023';
  end if;
  if p_evidence_excerpt is not null and (length(trim(p_evidence_excerpt))=0 or length(p_evidence_excerpt)>2000) then
    raise exception 'INVALID_EVIDENCE_EXCERPT' using errcode='22023';
  end if;
  if (p_source_page_number is null) <> (p_evidence_excerpt is null) then
    raise exception 'SOURCE_PAGE_AND_EVIDENCE_MUST_BE_PAIRED' using errcode='22023';
  end if;

  select * into v_shipment from public.shipments
   where id=p_shipment_id and tenant_id=p_tenant_id for update;
  if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_shipment.current_revision <> p_expected_revision then
    raise exception 'SHIPMENT_REVISION_CONFLICT' using errcode='40001';
  end if;
  if p_source_document_version_id is not null and not exists (
    select 1 from public.document_versions dv
    join public.shipment_documents sd on sd.tenant_id=dv.tenant_id and sd.document_id=dv.document_id
    where dv.id=p_source_document_version_id and dv.tenant_id=p_tenant_id and sd.shipment_id=p_shipment_id
  ) then raise exception 'SOURCE_DOCUMENT_NOT_LINKED_TO_SHIPMENT' using errcode='22023'; end if;

  select canonical_data into v_current_data from public.shipment_revisions
   where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=p_expected_revision;
  if not found then raise exception 'CURRENT_SHIPMENT_REVISION_MISSING' using errcode='55000'; end if;
  v_next_data := jsonb_set(v_current_data,string_to_array(p_field_name,'.'),coalesce(p_value,'null'::jsonb),true);
  v_next_revision := p_expected_revision + 1;
  v_hash := encode(extensions.digest(convert_to(v_next_data::text,'UTF8'),'sha256'),'hex');

  insert into public.shipment_revisions(tenant_id,shipment_id,revision_number,revision_hash,canonical_data,created_by)
  values(p_tenant_id,p_shipment_id,v_next_revision,v_hash,v_next_data,p_actor_user_id);
  insert into public.shipment_field_decisions(
    tenant_id,shipment_id,revision_number,field_name,decision_type,value_json,actor_user_id,reason,
    source_document_version_id,source_page_number,evidence_excerpt
  ) values(
    p_tenant_id,p_shipment_id,v_next_revision,p_field_name,p_decision_type,p_value,p_actor_user_id,trim(p_reason),
    p_source_document_version_id,p_source_page_number,p_evidence_excerpt
  );
  update public.shipments set current_revision=v_next_revision,state='needs_review',updated_at=now()
   where id=p_shipment_id and tenant_id=p_tenant_id;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,before_hash,after_hash,metadata)
  values(p_tenant_id,p_actor_user_id,'user','shipment.field_decision_recorded','shipment',p_shipment_id,trim(p_reason),
    (select revision_hash from public.shipment_revisions where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=p_expected_revision),
    v_hash,jsonb_build_object('field_name',p_field_name,'decision_type',p_decision_type,'revision_number',v_next_revision));
  return jsonb_build_object('shipment_id',p_shipment_id,'revision_number',v_next_revision,'revision_hash',v_hash);
end;
$function$;

create or replace function public.review_request_missing_information(
  p_tenant_id uuid,p_shipment_id uuid,p_actor_user_id uuid,p_reason text
) returns boolean
language plpgsql security definer set search_path=''
as $function$
declare v_state text;
begin
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'review.correct') then
    raise exception 'REVIEW_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 1 and 2000 then raise exception 'MISSING_INFORMATION_REASON_REQUIRED' using errcode='22023'; end if;
  select state into v_state from public.shipments where id=p_shipment_id and tenant_id=p_tenant_id for update;
  if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_state in ('approved','output_generated') then raise exception 'SHIPMENT_ALREADY_APPROVED' using errcode='55000'; end if;
  update public.shipments set state='needs_information',updated_at=now() where id=p_shipment_id and tenant_id=p_tenant_id;
  insert into public.outbox(tenant_id,event_type,schema_version,aggregate_type,aggregate_id,payload,correlation_id,available_at)
  values(p_tenant_id,'shipment.missing_information_requested',1,'shipment',p_shipment_id,
    jsonb_build_object('shipment_id',p_shipment_id,'reason',trim(p_reason),'requested_by',p_actor_user_id,'delivery_status','pending_dispatch_integration'),
    pg_catalog.gen_random_uuid()::text,now());
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
  values(p_tenant_id,p_actor_user_id,'user','shipment.missing_information_requested','shipment',p_shipment_id,trim(p_reason),jsonb_build_object('previous_state',v_state,'outbox_event_created',true));
  return true;
end;
$function$;

create or replace function public.review_resolve_conflict(
  p_tenant_id uuid,p_conflict_id uuid,p_actor_user_id uuid,p_expected_revision integer,
  p_selected_value jsonb,p_reason text
) returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare
  v_conflict public.conflicts%rowtype;
  v_shipment public.shipments%rowtype;
  v_current_data jsonb;
  v_next_data jsonb;
  v_next_revision integer;
  v_hash text;
begin
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'review.resolve_conflict') then
    raise exception 'CONFLICT_RESOLUTION_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 1 and 2000 then raise exception 'CONFLICT_RESOLUTION_REASON_REQUIRED' using errcode='22023'; end if;
  select * into v_conflict from public.conflicts where id=p_conflict_id and tenant_id=p_tenant_id for update;
  if not found then raise exception 'CONFLICT_NOT_FOUND' using errcode='P0002'; end if;
  if v_conflict.status <> 'open' then raise exception 'CONFLICT_ALREADY_CLOSED' using errcode='40001'; end if;
  select * into v_shipment from public.shipments where id=v_conflict.shipment_id and tenant_id=p_tenant_id for update;
  if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_shipment.current_revision <> p_expected_revision or v_conflict.revision_number <> p_expected_revision then raise exception 'SHIPMENT_REVISION_CONFLICT' using errcode='40001'; end if;
  select canonical_data into v_current_data from public.shipment_revisions where tenant_id=p_tenant_id and shipment_id=v_shipment.id and revision_number=p_expected_revision;
  if not found then raise exception 'CURRENT_SHIPMENT_REVISION_MISSING' using errcode='55000'; end if;
  if not exists(select 1 from jsonb_array_elements(v_conflict.candidate_values) as candidate(value) where candidate.value=coalesce(p_selected_value,'null'::jsonb)) then
    raise exception 'SELECTED_VALUE_NOT_A_CONFLICT_CANDIDATE' using errcode='22023';
  end if;
  v_next_data := jsonb_set(v_current_data,string_to_array(v_conflict.field_name,'.'),coalesce(p_selected_value,'null'::jsonb),true);
  v_next_revision := p_expected_revision+1;
  v_hash := encode(extensions.digest(convert_to(v_next_data::text,'UTF8'),'sha256'),'hex');
  insert into public.shipment_revisions(tenant_id,shipment_id,revision_number,revision_hash,canonical_data,created_by)
  values(p_tenant_id,v_shipment.id,v_next_revision,v_hash,v_next_data,p_actor_user_id);
  insert into public.shipment_field_decisions(tenant_id,shipment_id,revision_number,field_name,decision_type,value_json,actor_user_id,reason)
  values(p_tenant_id,v_shipment.id,v_next_revision,v_conflict.field_name,'source_conflict_resolved',p_selected_value,p_actor_user_id,trim(p_reason));
  update public.conflicts set status='resolved' where id=p_conflict_id and tenant_id=p_tenant_id;
  update public.shipments set current_revision=v_next_revision,state='needs_review',updated_at=now() where id=v_shipment.id and tenant_id=p_tenant_id;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,before_hash,after_hash,metadata)
  values(p_tenant_id,p_actor_user_id,'user','shipment.conflict_resolved','conflict',p_conflict_id,trim(p_reason),
    (select revision_hash from public.shipment_revisions where tenant_id=p_tenant_id and shipment_id=v_shipment.id and revision_number=p_expected_revision),
    v_hash,jsonb_build_object('shipment_id',v_shipment.id,'field_name',v_conflict.field_name,'revision_number',v_next_revision));
  return jsonb_build_object('shipment_id',v_shipment.id,'revision_number',v_next_revision,'revision_hash',v_hash);
end;
$function$;

create or replace function public.review_override_validation_blocker(
  p_tenant_id uuid,p_issue_id uuid,p_actor_user_id uuid,p_reason text
) returns boolean
language plpgsql security definer set search_path=''
as $function$
declare v_issue public.validation_issues%rowtype; v_shipment_id uuid; v_current_revision integer; v_issue_revision integer;
begin
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'validation.override_blocker') then
    raise exception 'VALIDATION_OVERRIDE_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 1 and 2000 then raise exception 'OVERRIDE_REASON_REQUIRED' using errcode='22023'; end if;
  select vi.* into v_issue from public.validation_issues vi
   join public.validation_runs vr on vr.id=vi.validation_run_id and vr.tenant_id=vi.tenant_id
   where vi.id=p_issue_id and vi.tenant_id=p_tenant_id and vi.severity='blocker' and vi.resolved_at is null
   for update of vi;
  if not found then raise exception 'OPEN_BLOCKER_NOT_FOUND' using errcode='P0002'; end if;
  select vr.shipment_id,vr.revision_number,s.current_revision into v_shipment_id,v_issue_revision,v_current_revision
    from public.validation_runs vr join public.shipments s on s.id=vr.shipment_id and s.tenant_id=vr.tenant_id
    where vr.id=v_issue.validation_run_id and vr.tenant_id=p_tenant_id for update of s;
  if v_issue_revision is distinct from v_current_revision then raise exception 'BLOCKER_NOT_FOR_CURRENT_REVISION' using errcode='55000'; end if;
  update public.validation_issues set resolved_at=now() where id=p_issue_id and tenant_id=p_tenant_id and resolved_at is null;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
  values(p_tenant_id,p_actor_user_id,'user','validation.blocker_overridden','validation_issue',p_issue_id,trim(p_reason),
    jsonb_build_object('shipment_id',v_shipment_id,'validation_run_id',v_issue.validation_run_id,'issue_code',v_issue.code,'field_name',v_issue.field_name));
  return true;
end;
$function$;

create or replace function public.review_approve_shipment(
  p_tenant_id uuid,p_shipment_id uuid,p_actor_user_id uuid
) returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare
  v_shipment public.shipments%rowtype;
  v_revision public.shipment_revisions%rowtype;
  v_validation public.validation_runs%rowtype;
  v_approval_id uuid;
begin
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'shipment.approve') then
    raise exception 'SHIPMENT_APPROVAL_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  select * into v_shipment from public.shipments where id=p_shipment_id and tenant_id=p_tenant_id for update;
  if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_shipment.state='approved' then
    select id into v_approval_id from public.approvals where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=v_shipment.current_revision limit 1;
    if v_approval_id is not null then return jsonb_build_object('approval_id',v_approval_id,'shipment_id',p_shipment_id,'revision_number',v_shipment.current_revision,'already_approved',true); end if;
  end if;
  if v_shipment.state <> 'ready_for_approval' then raise exception 'SHIPMENT_NOT_READY_FOR_APPROVAL' using errcode='55000'; end if;
  select * into v_revision from public.shipment_revisions where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=v_shipment.current_revision;
  if not found then raise exception 'CURRENT_SHIPMENT_REVISION_MISSING' using errcode='55000'; end if;
  select * into v_validation from public.validation_runs where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=v_shipment.current_revision order by created_at desc limit 1;
  if not found then raise exception 'CURRENT_REVISION_NOT_VALIDATED' using errcode='55000'; end if;
  if exists(select 1 from public.validation_issues where tenant_id=p_tenant_id and validation_run_id=v_validation.id and severity='blocker' and resolved_at is null) then
    raise exception 'UNRESOLVED_VALIDATION_BLOCKERS' using errcode='55000';
  end if;
  if exists(select 1 from public.conflicts where tenant_id=p_tenant_id and shipment_id=p_shipment_id and severity='blocker' and status='open') then
    raise exception 'UNRESOLVED_SHIPMENT_CONFLICTS' using errcode='55000';
  end if;
  select id into v_approval_id from public.approvals where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=v_shipment.current_revision limit 1;
  if v_approval_id is null then
    insert into public.approvals(tenant_id,shipment_id,revision_number,revision_hash,profile_id,profile_version,validation_run_id,actor_user_id)
    values(p_tenant_id,p_shipment_id,v_shipment.current_revision,v_revision.revision_hash,null,1,v_validation.id,p_actor_user_id)
    returning id into v_approval_id;
  end if;
  update public.shipments set state='approved',updated_at=now() where id=p_shipment_id and tenant_id=p_tenant_id;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,before_hash,after_hash,metadata)
  values(p_tenant_id,p_actor_user_id,'user','shipment.approved','shipment',p_shipment_id,v_revision.revision_hash,v_revision.revision_hash,
    jsonb_build_object('approval_id',v_approval_id,'revision_number',v_shipment.current_revision,'validation_run_id',v_validation.id));
  return jsonb_build_object('approval_id',v_approval_id,'shipment_id',p_shipment_id,'revision_number',v_shipment.current_revision,'revision_hash',v_revision.revision_hash);
end;
$function$;

revoke all on function public.review_record_field_decision(uuid,uuid,uuid,integer,text,jsonb,text,text,uuid,integer,text) from public,anon,authenticated;
revoke all on function public.review_request_missing_information(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.review_resolve_conflict(uuid,uuid,uuid,integer,jsonb,text) from public,anon,authenticated;
revoke all on function public.review_override_validation_blocker(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.review_approve_shipment(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.review_record_field_decision(uuid,uuid,uuid,integer,text,jsonb,text,text,uuid,integer,text) to service_role;
grant execute on function public.review_request_missing_information(uuid,uuid,uuid,text) to service_role;
grant execute on function public.review_resolve_conflict(uuid,uuid,uuid,integer,jsonb,text) to service_role;
grant execute on function public.review_override_validation_blocker(uuid,uuid,uuid,text) to service_role;
grant execute on function public.review_approve_shipment(uuid,uuid,uuid) to service_role;
