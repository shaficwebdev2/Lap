-- Phase 37: a format cannot be submitted for approval until the exact immutable
-- draft has passed a preview against a current tenant shipment revision.

create table if not exists public.tenant_output_profile_preview_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null,
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  revision_number integer not null check (revision_number > 0),
  output_type text not null check (output_type in ('csv','xml')),
  output_sha256_hex text check (output_sha256_hex is null or output_sha256_hex ~ '^[a-f0-9]{64}$'),
  schema_validated boolean not null default false,
  passed boolean not null,
  error_code text check (error_code is null or error_code ~ '^[A-Z0-9_:-]{1,120}$'),
  tested_by uuid not null references auth.users(id) on delete restrict,
  tested_at timestamptz not null default now(),
  constraint output_profile_preview_tenant_id_unique unique (tenant_id,id),
  constraint output_profile_preview_profile_fk foreign key (tenant_id,profile_id)
    references public.tenant_output_profiles(tenant_id,id) on delete restrict,
  constraint output_profile_preview_result_check check (
    (passed=true and output_sha256_hex is not null and error_code is null and (output_type='csv' or schema_validated=true))
    or (passed=false and error_code is not null)
  )
);
alter table public.tenant_output_profile_change_requests add column if not exists preview_run_id uuid;
do $block$ begin
  if not exists(select 1 from pg_constraint where conrelid='public.tenant_output_profile_change_requests'::regclass and conname='output_profile_change_preview_run_fk') then
    alter table public.tenant_output_profile_change_requests add constraint output_profile_change_preview_run_fk
      foreign key (tenant_id,preview_run_id) references public.tenant_output_profile_preview_runs(tenant_id,id) on delete restrict;
  end if;
end $block$;

create index if not exists tenant_output_profile_preview_latest_idx
  on public.tenant_output_profile_preview_runs(tenant_id,profile_id,tested_at desc);
alter table public.tenant_output_profile_preview_runs enable row level security;
create policy tenant_output_profile_preview_manager_read on public.tenant_output_profile_preview_runs
  for select to authenticated using (app_private.has_tenant_permission(auth.uid(),tenant_id,'outputs.manage_profile'));
revoke all on public.tenant_output_profile_preview_runs from anon,authenticated;
grant select on public.tenant_output_profile_preview_runs to authenticated;

create or replace function public.review_record_output_profile_preview(
 p_tenant_id uuid,p_actor_user_id uuid,p_profile_id uuid,p_shipment_id uuid,p_revision_number integer,
 p_output_type text,p_output_sha256_hex text,p_schema_validated boolean,p_passed boolean,p_error_code text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_profile public.tenant_output_profiles%rowtype;v_shipment public.shipments%rowtype;v_run public.tenant_output_profile_preview_runs%rowtype;
begin
  perform 1 from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'outputs.manage_profile') then
    raise exception 'OUTPUT_PROFILE_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  select * into v_profile from public.tenant_output_profiles where id=p_profile_id and tenant_id=p_tenant_id for share;
  if not found then raise exception 'OUTPUT_PROFILE_NOT_FOUND' using errcode='P0002'; end if;
  select * into v_shipment from public.shipments where id=p_shipment_id and tenant_id=p_tenant_id for share;
  if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002'; end if;
  if p_revision_number is null or p_revision_number<>v_shipment.current_revision then raise exception 'OUTPUT_PREVIEW_REVISION_STALE' using errcode='40001'; end if;
  if p_output_type is null or p_output_type not in ('csv','xml') or p_passed is null or p_schema_validated is null then raise exception 'INVALID_OUTPUT_PREVIEW_RESULT' using errcode='22023'; end if;
  if (v_profile.message_type='custom' and p_output_type<>'csv') or (v_profile.message_type<>'custom' and p_output_type<>'xml') then raise exception 'OUTPUT_PREVIEW_TYPE_MISMATCH' using errcode='22023'; end if;
  if p_passed and (p_output_sha256_hex is null or p_output_sha256_hex !~ '^[a-f0-9]{64}$' or (p_output_type='xml' and not p_schema_validated) or p_error_code is not null) then raise exception 'INVALID_OUTPUT_PREVIEW_RESULT' using errcode='22023'; end if;
  if not p_passed and (p_error_code is null or length(p_error_code)>120) then raise exception 'INVALID_OUTPUT_PREVIEW_RESULT' using errcode='22023'; end if;
  insert into public.tenant_output_profile_preview_runs(tenant_id,profile_id,shipment_id,revision_number,output_type,output_sha256_hex,schema_validated,passed,error_code,tested_by)
  values(p_tenant_id,p_profile_id,p_shipment_id,p_revision_number,p_output_type,p_output_sha256_hex,p_schema_validated,p_passed,p_error_code,p_actor_user_id)
  returning * into v_run;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
  values(p_tenant_id,p_actor_user_id,'user',case when p_passed then 'output.profile_preview_passed' else 'output.profile_preview_failed' end,
    'output_profile_preview_run',v_run.id,jsonb_build_object('profile_id',p_profile_id,'shipment_id',p_shipment_id,
    'revision_number',p_revision_number,'output_type',p_output_type,'output_sha256_hex',p_output_sha256_hex,
    'schema_validated',p_schema_validated,'error_code',p_error_code));
  return jsonb_build_object('id',v_run.id,'profile_id',p_profile_id,'shipment_id',p_shipment_id,
    'revision_number',p_revision_number,'output_type',p_output_type,'passed',p_passed,
    'schema_validated',p_schema_validated,'output_sha256_hex',p_output_sha256_hex,'error_code',p_error_code,'tested_at',v_run.tested_at);
end;
$function$;

revoke all on function public.review_record_output_profile_preview(uuid,uuid,uuid,uuid,integer,text,text,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.review_record_output_profile_preview(uuid,uuid,uuid,uuid,integer,text,text,boolean,boolean,text) to service_role;

-- Require a recent successful test against the exact draft and still-current shipment revision.
create or replace function public.review_submit_output_profile_change_request(
 p_tenant_id uuid,p_actor_user_id uuid,p_draft_profile_id uuid,p_base_profile_id uuid,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_draft public.tenant_output_profiles%rowtype;v_active_id uuid;v_request public.tenant_output_profile_change_requests%rowtype;v_preview public.tenant_output_profile_preview_runs%rowtype;
begin
  perform 1 from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'outputs.manage_profile') then
    raise exception 'OUTPUT_PROFILE_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'OUTPUT_CHANGE_REASON_REQUIRED' using errcode='22023'; end if;
  select * into v_draft from public.tenant_output_profiles where id=p_draft_profile_id and tenant_id=p_tenant_id for update;
  if not found or v_draft.is_active or v_draft.is_published then raise exception 'OUTPUT_CHANGE_DRAFT_NOT_FOUND_OR_IMMUTABLE' using errcode='55000'; end if;
  select id into v_active_id from public.tenant_output_profiles where tenant_id=p_tenant_id
    and target_system=v_draft.target_system and message_type=v_draft.message_type and profile_key=v_draft.profile_key
    and is_active=true and is_published=true for update;
  if v_active_id is distinct from p_base_profile_id then raise exception 'OUTPUT_CHANGE_BASE_VERSION_STALE' using errcode='40001'; end if;
  select r.* into v_preview from public.tenant_output_profile_preview_runs r
  join public.shipments s on s.id=r.shipment_id and s.tenant_id=r.tenant_id
  where r.tenant_id=p_tenant_id and r.profile_id=v_draft.id and r.passed=true
    and r.tested_at>=now()-interval '14 days' and r.revision_number=s.current_revision
    and r.output_type=case when v_draft.message_type='custom' then 'csv' else 'xml' end
    and (r.output_type<>'xml' or r.schema_validated=true)
  order by r.tested_at desc limit 1 for update of r,s;
  if not found then raise exception 'OUTPUT_PROFILE_PREVIEW_REQUIRED' using errcode='55000'; end if;
  if jsonb_array_length(v_draft.csv_columns)=0 and coalesce(v_draft.xml_mapping->'root'->>'name','')='' then
    raise exception 'OUTPUT_PROFILE_HAS_NO_PUBLISHED_OUTPUT' using errcode='22023';
  end if;
  if coalesce(v_draft.xml_mapping->'root'->>'name','')<>'' and (v_draft.target_system<>'asycuda_world' or v_draft.message_type not in ('awmds','awbolds','sad') or jsonb_array_length(v_draft.csv_columns)<>0) then raise exception 'INVALID_XML_OUTPUT_PROFILE' using errcode='22023'; end if;
  if coalesce(v_draft.xml_mapping->'root'->>'name','')<>'' and
    (coalesce(v_draft.xml_mapping->'root'->>'name','') !~ '^([A-Za-z_][A-Za-z0-9_.-]*:)?[A-Za-z_][A-Za-z0-9_.-]*$'
     or jsonb_typeof(v_draft.xml_mapping->'root'->'children') is distinct from 'array'
     or v_draft.xsd_storage_object_key is null
     or not exists(select 1 from storage.objects where bucket_id='shipment-schemas' and name=v_draft.xsd_storage_object_key)) then
    raise exception 'XML_MAPPING_OR_XSD_NOT_CONFIGURED' using errcode='22023';
  end if;
  if v_draft.xsd_bundle_manifest_object_key is not null and not exists(
    select 1 from storage.objects where bucket_id='shipment-schemas' and name=v_draft.xsd_bundle_manifest_object_key
  ) then raise exception 'OUTPUT_XSD_BUNDLE_MANIFEST_NOT_FOUND' using errcode='22023'; end if;
  insert into public.tenant_output_profile_change_requests(tenant_id,target_system,message_type,profile_key,base_profile_id,draft_profile_id,preview_run_id,reason,requested_by)
  values(p_tenant_id,v_draft.target_system,v_draft.message_type,v_draft.profile_key,p_base_profile_id,v_draft.id,v_preview.id,trim(p_reason),p_actor_user_id)
  returning * into v_request;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
  values(p_tenant_id,p_actor_user_id,'user','output.profile_change_submitted','output_profile_change_request',v_request.id,
    jsonb_build_object('draft_profile_id',v_draft.id,'preview_run_id',v_preview.id,'base_profile_id',p_base_profile_id,'target_system',v_draft.target_system,'message_type',v_draft.message_type,'profile_key',v_draft.profile_key));
  return jsonb_build_object('id',v_request.id,'tenant_id',v_request.tenant_id,'target_system',v_request.target_system,
    'message_type',v_request.message_type,'profile_key',v_request.profile_key,'base_profile_id',v_request.base_profile_id,
    'draft_profile_id',v_request.draft_profile_id,'reason',v_request.reason,'status',v_request.status,'requested_at',v_request.requested_at);
end;
$function$;
revoke all on function public.review_submit_output_profile_change_request(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.review_submit_output_profile_change_request(uuid,uuid,uuid,uuid,text) to service_role;


create or replace function public.review_decide_output_profile_change_request(
 p_tenant_id uuid,p_actor_user_id uuid,p_request_id uuid,p_decision text,p_review_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_request public.tenant_output_profile_change_requests%rowtype;v_draft public.tenant_output_profiles%rowtype;
v_active_id uuid;v_new public.tenant_output_profiles%rowtype;v_version integer;v_preview public.tenant_output_profile_preview_runs%rowtype;
begin
  perform 1 from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'outputs.approve_profile_change') then
    raise exception 'OUTPUT_PROFILE_APPROVAL_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_decision is null or p_decision not in ('approve','reject') or p_review_reason is null or length(trim(p_review_reason)) not between 10 and 500 then
    raise exception 'INVALID_OUTPUT_PROFILE_CHANGE_DECISION' using errcode='22023';
  end if;
  select * into v_request from public.tenant_output_profile_change_requests where id=p_request_id and tenant_id=p_tenant_id for update;
  if not found or v_request.status<>'submitted' then raise exception 'OUTPUT_PROFILE_CHANGE_REQUEST_NOT_PENDING' using errcode='55000'; end if;
  if v_request.requested_by=p_actor_user_id then raise exception 'OUTPUT_PROFILE_CHANGE_SELF_APPROVAL_FORBIDDEN' using errcode='42501'; end if;
  select * into v_draft from public.tenant_output_profiles where id=v_request.draft_profile_id and tenant_id=p_tenant_id for share;
  if not found or v_draft.is_active or v_draft.is_published or v_draft.target_system<>v_request.target_system
    or v_draft.message_type<>v_request.message_type or v_draft.profile_key<>v_request.profile_key then
    raise exception 'OUTPUT_CHANGE_DRAFT_CHANGED' using errcode='55000';
  end if;
  select id into v_active_id from public.tenant_output_profiles where tenant_id=p_tenant_id
    and target_system=v_request.target_system and message_type=v_request.message_type and profile_key=v_request.profile_key
    and is_active=true and is_published=true for update;
  if v_active_id is distinct from v_request.base_profile_id then raise exception 'OUTPUT_CHANGE_BASE_VERSION_STALE' using errcode='40001'; end if;
  if p_decision='reject' then
    update public.tenant_output_profile_change_requests set status='rejected',reviewed_by=p_actor_user_id,reviewed_at=now(),review_reason=trim(p_review_reason),updated_at=now()
    where id=v_request.id and tenant_id=p_tenant_id returning * into v_request;
    insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
    values(p_tenant_id,p_actor_user_id,'user','output.profile_change_rejected','output_profile_change_request',v_request.id,
      jsonb_build_object('draft_profile_id',v_request.draft_profile_id,'requested_by',v_request.requested_by));
    return jsonb_build_object('id',v_request.id,'status',v_request.status,'reviewed_at',v_request.reviewed_at);
  end if;
  select r.* into v_preview from public.tenant_output_profile_preview_runs r
  join public.shipments s on s.id=r.shipment_id and s.tenant_id=r.tenant_id
  where r.tenant_id=p_tenant_id and r.profile_id=v_draft.id and r.passed=true
    and r.tested_at>=now()-interval '14 days' and r.revision_number=s.current_revision
    and r.output_type=case when v_draft.message_type='custom' then 'csv' else 'xml' end
    and (r.output_type<>'xml' or r.schema_validated=true)
  order by r.tested_at desc limit 1 for update of r,s;
  if not found then raise exception 'OUTPUT_PROFILE_PREVIEW_REQUIRED' using errcode='55000'; end if;
  select coalesce(max(version),0)+1 into v_version from public.tenant_output_profiles where tenant_id=p_tenant_id;
  update public.tenant_output_profiles set is_active=false where tenant_id=p_tenant_id and target_system=v_request.target_system
    and message_type=v_request.message_type and profile_key=v_request.profile_key and is_active=true;
  insert into public.tenant_output_profiles(tenant_id,name,version,target_system,message_type,profile_key,csv_columns,xml_mapping,
    xsd_storage_object_key,xsd_bundle_manifest_object_key,is_active,is_published,created_by,updated_by)
  values(p_tenant_id,v_draft.name,v_version,v_draft.target_system,v_draft.message_type,v_draft.profile_key,v_draft.csv_columns,
    v_draft.xml_mapping,v_draft.xsd_storage_object_key,v_draft.xsd_bundle_manifest_object_key,true,true,p_actor_user_id,p_actor_user_id)
  returning * into v_new;
  update public.tenant_output_profile_change_requests set status='published',reviewed_by=p_actor_user_id,reviewed_at=now(),
    review_reason=trim(p_review_reason),preview_run_id=v_preview.id,published_profile_id=v_new.id,published_at=now(),updated_at=now()
  where id=v_request.id and tenant_id=p_tenant_id returning * into v_request;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
  values(p_tenant_id,p_actor_user_id,'user','output.profile_change_published','output_profile_change_request',v_request.id,
    jsonb_build_object('draft_profile_id',v_draft.id,'preview_run_id',v_preview.id,'published_profile_id',v_new.id,'published_version',v_new.version,
      'previous_profile_id',v_request.base_profile_id,'target_system',v_new.target_system,'message_type',v_new.message_type,'profile_key',v_new.profile_key));
  return jsonb_build_object('id',v_request.id,'status',v_request.status,'published_profile_id',v_new.id,
    'published_version',v_new.version,'preview_run_id',v_preview.id,'reviewed_at',v_request.reviewed_at);
end;
$function$;
revoke all on function public.review_decide_output_profile_change_request(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.review_decide_output_profile_change_request(uuid,uuid,uuid,text,text) to service_role;
