-- Rebuilt Phases 72-77 migration: platform-admin managed, sample-derived, versioned company output profiles.
-- The service-role RPCs are reachable only through API routes that enforce PLATFORM_ADMIN_USER_IDS.
-- Never grant these RPCs to anon/authenticated.

alter table public.tenant_output_profiles
  add column if not exists csv_options jsonb not null default '{}'::jsonb,
  add column if not exists onboarding_session_id uuid,
  add column if not exists onboarding_evidence jsonb not null default '[]'::jsonb;

do $block$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.tenant_output_profiles'::regclass and conname='tenant_output_profiles_onboarding_session_fk') then
    alter table public.tenant_output_profiles add constraint tenant_output_profiles_onboarding_session_fk
      foreign key (tenant_id,onboarding_session_id)
      references public.format_onboarding_sessions(tenant_id,id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.tenant_output_profiles'::regclass and conname='tenant_output_profiles_csv_options_object') then
    alter table public.tenant_output_profiles add constraint tenant_output_profiles_csv_options_object
      check (jsonb_typeof(csv_options)='object');
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.tenant_output_profiles'::regclass and conname='tenant_output_profiles_onboarding_evidence_array') then
    alter table public.tenant_output_profiles add constraint tenant_output_profiles_onboarding_evidence_array
      check (jsonb_typeof(onboarding_evidence)='array');
  end if;
end $block$;

update storage.buckets set public=false,allowed_mime_types=array['application/xml','text/xml','application/json'] where id='shipment-schemas';

create index if not exists tenant_output_profiles_onboarding_session_idx
  on public.tenant_output_profiles(tenant_id,onboarding_session_id,created_at desc);

create or replace function public.review_set_tenant_onboarding_step(
 p_tenant_id uuid,p_actor_user_id uuid,p_step_code text,p_status text,p_evidence_summary text default null
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_step public.tenant_onboarding_steps%rowtype;v_previous text[]:=array[]::text[];v_expected text[]:=array['company_details','users_and_roles','document_intake','output_formats','sample_validation','customer_acceptance'];v_idx integer;
begin
  perform 1 from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'company.settings.manage') then
    raise exception 'COMPANY_SETTINGS_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_step_code='output_formats' then raise exception 'PLATFORM_ADMIN_REQUIRED_FOR_OUTPUT_FORMATS' using errcode='42501'; end if;
  if p_step_code is null or not (p_step_code=any(v_expected)) or p_status not in ('pending','in_progress','completed','blocked') then
    raise exception 'INVALID_ONBOARDING_STEP' using errcode='22023';
  end if;
  v_idx:=array_position(v_expected,p_step_code);
  if v_idx>1 then
    select array_agg(step_code) into v_previous from public.tenant_onboarding_steps
    where tenant_id=p_tenant_id and step_code=any(v_expected[1:v_idx-1]) and status='completed';
    if coalesce(cardinality(v_previous),0)<>v_idx-1 then raise exception 'ONBOARDING_PREVIOUS_STEP_INCOMPLETE' using errcode='55000'; end if;
  end if;
  if p_status in ('completed','blocked') then
    if length(trim(coalesce(p_evidence_summary,''))) not between 10 and 500 then raise exception 'ONBOARDING_EVIDENCE_REQUIRED' using errcode='22023'; end if;
  end if;
  if p_status='completed' then
    if p_step_code='company_details' and not exists(select 1 from public.tenant_operational_profiles where tenant_id=p_tenant_id and length(trim(legal_name))>0) then
      raise exception 'ONBOARDING_COMPANY_PROFILE_REQUIRED' using errcode='55000';
    end if;
    if p_step_code='users_and_roles' and not exists(
      select 1 from public.tenant_memberships tm join public.membership_roles mr on mr.tenant_id=tm.tenant_id and mr.membership_id=tm.id
      join public.roles r on r.id=mr.role_id where tm.tenant_id=p_tenant_id and tm.status='active' and r.scope='tenant' and r.code='company_admin'
    ) then raise exception 'ONBOARDING_ACTIVE_COMPANY_ADMIN_REQUIRED' using errcode='55000'; end if;
    if p_step_code='document_intake' and not exists(
      select 1 from public.documents where tenant_id=p_tenant_id
      union all select 1 from public.integrations where tenant_id=p_tenant_id and status='active'
    ) then raise exception 'ONBOARDING_DOCUMENT_INTAKE_SOURCE_REQUIRED' using errcode='55000'; end if;
    if p_step_code='output_formats' and not exists(select 1 from public.tenant_output_profiles where tenant_id=p_tenant_id and is_active=true and is_published=true) then
      raise exception 'ONBOARDING_PUBLISHED_OUTPUT_PROFILE_REQUIRED' using errcode='55000';
    end if;
    if p_step_code='sample_validation' and not exists(select 1 from public.outputs where tenant_id=p_tenant_id) then
      raise exception 'ONBOARDING_SAMPLE_OUTPUT_REQUIRED' using errcode='55000';
    end if;
  end if;
  update public.tenant_onboarding_steps set status=p_status,evidence_summary=case when p_status in ('completed','blocked') then trim(p_evidence_summary) else null end,
    updated_by=p_actor_user_id,completed_by=case when p_status='completed' then p_actor_user_id else null end,
    completed_at=case when p_status='completed' then now() else null end,updated_at=now()
  where tenant_id=p_tenant_id and step_code=p_step_code returning * into v_step;
  if not found then raise exception 'ONBOARDING_STEP_NOT_FOUND' using errcode='P0002'; end if;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
  values(p_tenant_id,p_actor_user_id,'user','company.onboarding_step_updated','tenant_onboarding_step',p_tenant_id,
    jsonb_build_object('step_code',p_step_code,'status',p_status,'evidence_recorded',p_status='completed'));
  return jsonb_build_object('step_code',v_step.step_code,'status',v_step.status,'evidence_summary',v_step.evidence_summary,
    'completed_at',v_step.completed_at,'updated_at',v_step.updated_at);
end;
$function$;


create or replace function public.platform_set_tenant_onboarding_step(
 p_tenant_id uuid,p_actor_user_id uuid,p_step_code text,p_status text,p_evidence_summary text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_step public.tenant_onboarding_steps%rowtype;v_previous text[]:=array[]::text[];
 v_expected text[]:=array['company_details','users_and_roles','document_intake','output_formats','sample_validation','customer_acceptance'];v_idx integer;
begin
  perform 1 from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023'; end if;
  if p_step_code is null or not (p_step_code=any(v_expected)) or p_status is null or p_status not in ('pending','in_progress','completed','blocked') then
    raise exception 'INVALID_ONBOARDING_STEP' using errcode='22023';
  end if;
  v_idx:=array_position(v_expected,p_step_code);
  if v_idx>1 then
    select array_agg(step_code) into v_previous from public.tenant_onboarding_steps
    where tenant_id=p_tenant_id and step_code=any(v_expected[1:v_idx-1]) and status='completed';
    if coalesce(cardinality(v_previous),0)<>v_idx-1 then raise exception 'ONBOARDING_PREVIOUS_STEP_INCOMPLETE' using errcode='55000'; end if;
  end if;
  if p_status in ('completed','blocked') and length(trim(coalesce(p_evidence_summary,''))) not between 10 and 500 then
    raise exception 'ONBOARDING_EVIDENCE_REQUIRED' using errcode='22023';
  end if;
  if p_status='completed' then
    if p_step_code='company_details' and not exists(select 1 from public.tenant_operational_profiles where tenant_id=p_tenant_id and length(trim(legal_name))>0) then raise exception 'ONBOARDING_COMPANY_PROFILE_REQUIRED' using errcode='55000'; end if;
    if p_step_code='users_and_roles' and not exists(select 1 from public.tenant_memberships tm join public.membership_roles mr on mr.tenant_id=tm.tenant_id and mr.membership_id=tm.id join public.roles r on r.id=mr.role_id where tm.tenant_id=p_tenant_id and tm.status='active' and r.scope='tenant' and r.code='company_admin') then raise exception 'ONBOARDING_ACTIVE_COMPANY_ADMIN_REQUIRED' using errcode='55000'; end if;
    if p_step_code='document_intake' and not exists(select 1 from public.documents where tenant_id=p_tenant_id union all select 1 from public.integrations where tenant_id=p_tenant_id and status='active') then raise exception 'ONBOARDING_DOCUMENT_INTAKE_SOURCE_REQUIRED' using errcode='55000'; end if;
    if p_step_code='output_formats' and (not exists(select 1 from public.tenant_output_profiles where tenant_id=p_tenant_id and target_system='generic' and message_type='custom' and is_active=true and is_published=true) or not exists(select 1 from public.tenant_output_profiles where tenant_id=p_tenant_id and target_system='asycuda_world' and message_type in ('awmds','awbolds','sad') and is_active=true and is_published=true)) then raise exception 'ONBOARDING_BOTH_XML_AND_CSV_PROFILES_REQUIRED' using errcode='55000'; end if;
    if p_step_code='sample_validation' and not exists(select 1 from public.outputs where tenant_id=p_tenant_id) then raise exception 'ONBOARDING_SAMPLE_OUTPUT_REQUIRED' using errcode='55000'; end if;
  end if;
  update public.tenant_onboarding_steps set status=p_status,evidence_summary=case when p_status in ('completed','blocked') then trim(p_evidence_summary) else null end,
    updated_by=p_actor_user_id,completed_by=case when p_status='completed' then p_actor_user_id else null end,
    completed_at=case when p_status='completed' then now() else null end,updated_at=now()
  where tenant_id=p_tenant_id and step_code=p_step_code returning * into v_step;
  if not found then raise exception 'ONBOARDING_STEP_NOT_FOUND' using errcode='P0002'; end if;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
  values(p_tenant_id,p_actor_user_id,'platform_support','platform.company_onboarding_step_updated','tenant_onboarding_step',p_tenant_id,trim(p_reason),
    jsonb_build_object('step_code',p_step_code,'status',p_status,'evidence_recorded',p_status in ('completed','blocked')));
  return jsonb_build_object('step_code',v_step.step_code,'status',v_step.status,'evidence_summary',v_step.evidence_summary,
    'completed_at',v_step.completed_at,'updated_at',v_step.updated_at);
end;
$function$;


create or replace function public.platform_record_format_sample_scan(
 p_tenant_id uuid,p_session_id uuid,p_sample_id uuid,p_actor_user_id uuid,p_scan_status text,p_threat_name text,p_error_code text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_sample public.format_onboarding_samples%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';end if;
 if p_scan_status not in ('clean','rejected','quarantined') or p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'FORMAT_SAMPLE_SCAN_RESULT_INVALID' using errcode='22023';end if;
 select * into v_sample from public.format_onboarding_samples where tenant_id=p_tenant_id and session_id=p_session_id and id=p_sample_id for update;
 if not found then raise exception 'FORMAT_SAMPLE_NOT_FOUND' using errcode='P0002';end if;
 if v_sample.scan_status='clean' and p_scan_status<>'clean' then raise exception 'FORMAT_SAMPLE_SCAN_STATE_REGRESSION' using errcode='55000';end if;
 if v_sample.scan_status='rejected' and p_scan_status<>'rejected' then raise exception 'FORMAT_SAMPLE_SCAN_STATE_REGRESSION' using errcode='55000';end if;
 update public.format_onboarding_samples set scan_status=p_scan_status where id=p_sample_id returning * into v_sample;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,p_actor_user_id,'platform_support','platform.format_sample_security_scan_recorded','format_onboarding_sample',p_sample_id,trim(p_reason),
 jsonb_build_object('session_id',p_session_id,'scan_status',p_scan_status,'threat_name',left(coalesce(p_threat_name,''),200),'error_code',left(coalesce(p_error_code,''),120),'sha256',v_sample.sha256_hex));
 return jsonb_build_object('sample_id',v_sample.id,'scan_status',v_sample.scan_status,'sha256_hex',v_sample.sha256_hex);
end;$function$;

create or replace function public.platform_record_xsd_bundle_upload(
 p_tenant_id uuid,p_session_id uuid,p_actor_user_id uuid,p_root_storage_key text,p_manifest_storage_key text,
 p_bundle_sha256_hex text,p_file_count integer,p_total_bytes bigint,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_session public.format_onboarding_sessions%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';end if;
 if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023';end if;
 if p_bundle_sha256_hex is null or p_bundle_sha256_hex !~ '^[a-f0-9]{64}$' or p_file_count is null or p_file_count not between 1 and 50 or p_total_bytes is null or p_total_bytes not between 1 and 20971520
   or p_root_storage_key is null or p_root_storage_key !~ ('^'||p_tenant_id::text||'/schemas/[a-f0-9]{64}[.]xsd$')
   or p_manifest_storage_key is null or p_manifest_storage_key !~ ('^'||p_tenant_id::text||'/schemas/bundles/'||p_bundle_sha256_hex||'/manifest[.]json$') then raise exception 'INVALID_XSD_BUNDLE_AUDIT_METADATA' using errcode='22023';end if;
 select * into v_session from public.format_onboarding_sessions where tenant_id=p_tenant_id and id=p_session_id for update;
 if not found or v_session.status='published' then raise exception 'FORMAT_ONBOARDING_SESSION_NOT_FOUND_OR_LOCKED' using errcode='55000';end if;
 if not exists(select 1 from storage.objects where bucket_id='shipment-schemas' and name=p_root_storage_key)
   or not exists(select 1 from storage.objects where bucket_id='shipment-schemas' and name=p_manifest_storage_key) then raise exception 'OUTPUT_XSD_BUNDLE_NOT_STORED' using errcode='55000';end if;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,p_actor_user_id,'platform_support','platform.output_xsd_bundle_uploaded','output_xsd_bundle',p_session_id,trim(p_reason),
 jsonb_build_object('session_id',p_session_id,'root_storage_key',p_root_storage_key,'manifest_storage_key',p_manifest_storage_key,'bundle_sha256_hex',p_bundle_sha256_hex,'file_count',p_file_count,'total_bytes',p_total_bytes));
 return jsonb_build_object('session_id',p_session_id,'bundle_sha256_hex',p_bundle_sha256_hex,'file_count',p_file_count,'total_bytes',p_total_bytes,'audited',true);
end;$function$;

create or replace function public.platform_save_company_output_profile_draft(
 p_tenant_id uuid,p_actor_user_id uuid,p_session_id uuid,p_name text,p_target_system text,p_message_type text,p_profile_key text,
 p_csv_columns jsonb,p_csv_options jsonb,p_xml_mapping jsonb,p_xsd_storage_object_key text,p_xsd_bundle_manifest_object_key text,p_evidence jsonb,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_profile public.tenant_output_profiles%rowtype;v_session public.format_onboarding_sessions%rowtype;v_version integer;v_format text;v_evidence_count integer;v_sample_analysis jsonb;v_profile_headers jsonb;
begin
 perform 1 from public.tenants where id=p_tenant_id and status='active' for update;
 if not found then raise exception 'ACTIVE_TENANT_REQUIRED' using errcode='55000';end if;
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';end if;
 if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023';end if;
 if p_name is null or length(trim(p_name)) not between 1 and 120 or p_target_system is null or p_target_system !~ '^[a-z][a-z0-9_-]{1,39}$'
   or p_message_type is null or p_message_type not in ('custom','awmds','awbolds','sad') or p_profile_key is null or p_profile_key !~ '^[a-z][a-z0-9_-]{1,59}$'
   or jsonb_typeof(p_csv_columns) is distinct from 'array' or jsonb_array_length(p_csv_columns)>200
   or jsonb_typeof(p_csv_options) is distinct from 'object' or jsonb_typeof(p_xml_mapping) is distinct from 'object'
   or jsonb_typeof(p_evidence) is distinct from 'array' or jsonb_array_length(p_evidence)<1 or jsonb_array_length(p_evidence)>10 then
   raise exception 'INVALID_OUTPUT_PROFILE' using errcode='22023';end if;
 select * into v_session from public.format_onboarding_sessions where id=p_session_id and tenant_id=p_tenant_id for update;
 if not found or v_session.status not in ('collecting_samples','analysis_ready','mapping','testing') then raise exception 'FORMAT_ONBOARDING_SESSION_NOT_FOUND_OR_LOCKED' using errcode='55000';end if;
 if p_message_type='custom' then
   v_format:='csv';
   if jsonb_array_length(p_csv_columns)<1 or p_target_system<>'generic' or p_xml_mapping<>'{}'::jsonb or p_xsd_storage_object_key is not null or p_xsd_bundle_manifest_object_key is not null then raise exception 'INVALID_CSV_OUTPUT_PROFILE' using errcode='22023';end if;
 else
   v_format:='xml';
   if p_target_system<>'asycuda_world' or jsonb_array_length(p_csv_columns)<>0 or coalesce(p_xml_mapping->'root'->>'name','')='' or p_xsd_storage_object_key is null
     or p_xsd_storage_object_key !~ ('^'||p_tenant_id::text||'/schemas/[a-f0-9]{64}[.]xsd$')
     or not exists(select 1 from storage.objects where bucket_id='shipment-schemas' and name=p_xsd_storage_object_key) then raise exception 'XML_MAPPING_OR_XSD_NOT_CONFIGURED' using errcode='22023';end if;
   if p_xsd_bundle_manifest_object_key is not null and (p_xsd_bundle_manifest_object_key !~ ('^'||p_tenant_id::text||'/schemas/bundles/[a-f0-9]{64}/manifest[.]json$') or not exists(select 1 from storage.objects where bucket_id='shipment-schemas' and name=p_xsd_bundle_manifest_object_key)) then raise exception 'OUTPUT_XSD_BUNDLE_MANIFEST_NOT_FOUND' using errcode='22023';end if;
 end if;
 select count(*) into v_evidence_count from jsonb_array_elements(p_evidence) as e(item)
 join public.format_onboarding_samples s on s.id=(e.item->>'sample_id')::uuid and s.tenant_id=p_tenant_id and s.session_id=p_session_id
 where s.scan_status='clean' and s.analysis_status='analysis_ready' and s.sha256_hex=(e.item->>'sha256_hex') and s.format in (v_format,'xsd');
 if v_evidence_count<>jsonb_array_length(p_evidence) then raise exception 'OUTPUT_PROFILE_SAMPLE_NOT_VERIFIED' using errcode='22023';end if;
 if not exists(select 1 from jsonb_array_elements(p_evidence) as e(item) join public.format_onboarding_samples s on s.id=(e.item->>'sample_id')::uuid where s.tenant_id=p_tenant_id and s.session_id=p_session_id and s.format=v_format and s.scan_status='clean' and s.analysis_status='analysis_ready') then raise exception 'OUTPUT_PROFILE_MATCHING_SAMPLE_REQUIRED' using errcode='22023';end if;
 if v_format='csv' then
  select s.analysis_result into v_sample_analysis from jsonb_array_elements(p_evidence) as e(item) join public.format_onboarding_samples s on s.id=(e.item->>'sample_id')::uuid where s.tenant_id=p_tenant_id and s.session_id=p_session_id and s.format='csv' limit 1;
  select jsonb_agg(item->>'header' order by ordinality) into v_profile_headers from jsonb_array_elements(p_csv_columns) with ordinality as c(item,ordinality);
  if not exists(select 1 from jsonb_array_elements(p_evidence) as e(item) join public.format_onboarding_samples s on s.id=(e.item->>'sample_id')::uuid where s.tenant_id=p_tenant_id and s.session_id=p_session_id and s.format='csv' and e.item->>'header_confirmed'='true') then raise exception 'CSV_SAMPLE_HEADER_CONFIRMATION_REQUIRED' using errcode='22023';end if;
  if jsonb_typeof(v_sample_analysis->'headers') is distinct from 'array' or coalesce(jsonb_array_length(v_sample_analysis->'duplicate_headers'),0)>0
    or coalesce((v_sample_analysis->>'inconsistent_row_count')::integer,0)>0 or v_profile_headers is distinct from v_sample_analysis->'headers'
    or p_csv_options->>'delimiter' is distinct from (case when v_sample_analysis->>'delimiter'='tab' then E'\t' else v_sample_analysis->>'delimiter' end)
    or p_csv_options->>'line_ending' is distinct from v_sample_analysis->>'line_ending'
    or p_csv_options->>'encoding' is distinct from v_sample_analysis->>'encoding'
    or p_csv_options->>'include_header' is distinct from 'true' then
    raise exception 'CSV_PROFILE_HEADERS_DO_NOT_MATCH_SAMPLE' using errcode='22023';end if;
 end if;
 select coalesce(max(version),0)+1 into v_version from public.tenant_output_profiles where tenant_id=p_tenant_id and target_system=p_target_system and message_type=p_message_type and profile_key=p_profile_key;
 insert into public.tenant_output_profiles(tenant_id,name,version,target_system,message_type,profile_key,csv_columns,xml_mapping,xsd_storage_object_key,xsd_bundle_manifest_object_key,csv_options,onboarding_session_id,onboarding_evidence,is_active,is_published,created_by,updated_by)
 values(p_tenant_id,trim(p_name),v_version,p_target_system,p_message_type,p_profile_key,p_csv_columns,p_xml_mapping,p_xsd_storage_object_key,p_xsd_bundle_manifest_object_key,p_csv_options,p_session_id,p_evidence,false,false,p_actor_user_id,p_actor_user_id)
 returning * into v_profile;
 -- Keep the collection open while the platform administrator configures both formats.
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,p_actor_user_id,'platform_support','platform.output_profile_draft_created','tenant_output_profile',v_profile.id,trim(p_reason),
 jsonb_build_object('session_id',p_session_id,'version',v_profile.version,'format',v_format,'target_system',p_target_system,'message_type',p_message_type,'profile_key',p_profile_key,'evidence',p_evidence));
 return jsonb_build_object('id',v_profile.id,'tenant_id',v_profile.tenant_id,'name',v_profile.name,'version',v_profile.version,'target_system',v_profile.target_system,'message_type',v_profile.message_type,'profile_key',v_profile.profile_key,'csv_columns',v_profile.csv_columns,'csv_options',v_profile.csv_options,'xml_mapping',v_profile.xml_mapping,'xsd_storage_object_key',v_profile.xsd_storage_object_key,'xsd_bundle_manifest_object_key',v_profile.xsd_bundle_manifest_object_key,'onboarding_session_id',v_profile.onboarding_session_id,'is_active',false,'is_published',false);
end;$function$;

create or replace function public.platform_record_output_profile_preview(
 p_tenant_id uuid,p_actor_user_id uuid,p_profile_id uuid,p_shipment_id uuid,p_revision_number integer,
 p_output_type text,p_output_sha256_hex text,p_schema_validated boolean,p_passed boolean,p_error_code text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_profile public.tenant_output_profiles%rowtype;v_shipment public.shipments%rowtype;v_run public.tenant_output_profile_preview_runs%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';end if;
 select * into v_profile from public.tenant_output_profiles where id=p_profile_id and tenant_id=p_tenant_id for share;
 if not found or v_profile.is_published  then raise exception 'OUTPUT_PROFILE_DRAFT_NOT_FOUND' using errcode='P0002';end if;
 select * into v_shipment from public.shipments where id=p_shipment_id and tenant_id=p_tenant_id for share;
 if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002';end if;
 if p_revision_number is null or p_revision_number<>v_shipment.current_revision then raise exception 'OUTPUT_PREVIEW_REVISION_STALE' using errcode='40001';end if;
 if p_output_type not in ('csv','xml') or p_passed is null or p_schema_validated is null or (v_profile.message_type='custom' and p_output_type<>'csv') or (v_profile.message_type<>'custom' and p_output_type<>'xml') then raise exception 'INVALID_OUTPUT_PREVIEW_RESULT' using errcode='22023';end if;
 if p_passed and (p_output_sha256_hex is null or p_output_sha256_hex !~ '^[a-f0-9]{64}$' or (p_output_type='xml' and not p_schema_validated) or p_error_code is not null) then raise exception 'INVALID_OUTPUT_PREVIEW_RESULT' using errcode='22023';end if;
 if not p_passed and (p_error_code is null or p_error_code !~ '^[A-Z0-9_:-]{1,120}$') then raise exception 'INVALID_OUTPUT_PREVIEW_RESULT' using errcode='22023';end if;
 insert into public.tenant_output_profile_preview_runs(tenant_id,profile_id,shipment_id,revision_number,output_type,output_sha256_hex,schema_validated,passed,error_code,tested_by)
 values(p_tenant_id,p_profile_id,p_shipment_id,p_revision_number,p_output_type,p_output_sha256_hex,p_schema_validated,p_passed,p_error_code,p_actor_user_id) returning * into v_run;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'platform_support',case when p_passed then 'platform.output_profile_preview_passed' else 'platform.output_profile_preview_failed' end,'output_profile_preview_run',v_run.id,
 jsonb_build_object('profile_id',p_profile_id,'shipment_id',p_shipment_id,'revision_number',p_revision_number,'output_type',p_output_type,'sha256',p_output_sha256_hex,'schema_validated',p_schema_validated,'error_code',p_error_code));
 return jsonb_build_object('id',v_run.id,'profile_id',p_profile_id,'shipment_id',p_shipment_id,'revision_number',p_revision_number,'output_type',p_output_type,'passed',p_passed,'schema_validated',p_schema_validated,'output_sha256_hex',p_output_sha256_hex,'error_code',p_error_code,'tested_at',v_run.tested_at);
end;$function$;

create or replace function public.platform_publish_company_output_profile(
 p_tenant_id uuid,p_actor_user_id uuid,p_profile_id uuid,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_draft public.tenant_output_profiles%rowtype;v_run public.tenant_output_profile_preview_runs%rowtype;v_published public.tenant_output_profiles%rowtype;
begin
 perform 1 from public.tenants where id=p_tenant_id and status='active' for update;
 if not found then raise exception 'ACTIVE_TENANT_REQUIRED' using errcode='55000';end if;
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';end if;
 if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023';end if;
 select * into v_draft from public.tenant_output_profiles where id=p_profile_id and tenant_id=p_tenant_id for update;
 if not found or v_draft.is_active or v_draft.is_published or v_draft.onboarding_session_id is null then raise exception 'OUTPUT_PROFILE_DRAFT_NOT_FOUND' using errcode='55000';end if;
 select r.* into v_run from public.tenant_output_profile_preview_runs r join public.shipments s on s.id=r.shipment_id and s.tenant_id=r.tenant_id
 where r.tenant_id=p_tenant_id and r.profile_id=p_profile_id and r.passed=true and r.tested_at>=now()-interval '14 days'
 and r.revision_number=s.current_revision and r.output_type=case when v_draft.message_type='custom' then 'csv' else 'xml' end
 and (r.output_type<>'xml' or r.schema_validated=true) order by r.tested_at desc limit 1 for update of r,s;
 if not found then raise exception 'OUTPUT_PROFILE_PREVIEW_REQUIRED' using errcode='55000';end if;
 update public.tenant_output_profiles set is_active=false where tenant_id=p_tenant_id and target_system=v_draft.target_system and message_type=v_draft.message_type and profile_key=v_draft.profile_key and id<>v_draft.id and is_active=true;
 update public.tenant_output_profiles set is_active=true,is_published=true,updated_by=p_actor_user_id,updated_at=now() where id=v_draft.id and tenant_id=p_tenant_id returning * into v_published;
 update public.format_onboarding_sessions set status=case when
   exists(select 1 from public.tenant_output_profiles p where p.tenant_id=p_tenant_id and p.onboarding_session_id=v_draft.onboarding_session_id and p.is_active and p.is_published and p.message_type='custom')
   and exists(select 1 from public.tenant_output_profiles p where p.tenant_id=p_tenant_id and p.onboarding_session_id=v_draft.onboarding_session_id and p.is_active and p.is_published and p.message_type<>'custom')
   then 'published' else 'testing' end,updated_at=now() where id=v_draft.onboarding_session_id and tenant_id=p_tenant_id;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,p_actor_user_id,'platform_support','platform.output_profile_published','tenant_output_profile',v_published.id,trim(p_reason),
 jsonb_build_object('profile_id',v_published.id,'version',v_published.version,'preview_run_id',v_run.id,'session_id',v_draft.onboarding_session_id,'target_system',v_published.target_system,'message_type',v_published.message_type,'profile_key',v_published.profile_key));
 return jsonb_build_object('id',v_published.id,'name',v_published.name,'version',v_published.version,'target_system',v_published.target_system,'message_type',v_published.message_type,'profile_key',v_published.profile_key,'is_active',true,'is_published',true,'preview_run_id',v_run.id);
end;$function$;

revoke all on function public.platform_record_format_sample_scan(uuid,uuid,uuid,uuid,text,text,text,text) from public,anon,authenticated;
revoke all on function public.platform_record_xsd_bundle_upload(uuid,uuid,uuid,text,text,text,integer,bigint,text) from public,anon,authenticated;
revoke all on function public.platform_save_company_output_profile_draft(uuid,uuid,uuid,text,text,text,text,jsonb,jsonb,jsonb,text,text,jsonb,text) from public,anon,authenticated;
revoke all on function public.platform_record_output_profile_preview(uuid,uuid,uuid,uuid,integer,text,text,boolean,boolean,text) from public,anon,authenticated;
revoke all on function public.platform_publish_company_output_profile(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.platform_record_format_sample_scan(uuid,uuid,uuid,uuid,text,text,text,text) to service_role;
grant execute on function public.platform_record_xsd_bundle_upload(uuid,uuid,uuid,text,text,text,integer,bigint,text) to service_role;
grant execute on function public.platform_save_company_output_profile_draft(uuid,uuid,uuid,text,text,text,text,jsonb,jsonb,jsonb,text,text,jsonb,text) to service_role;
grant execute on function public.platform_record_output_profile_preview(uuid,uuid,uuid,uuid,integer,text,text,boolean,boolean,text) to service_role;
grant execute on function public.platform_publish_company_output_profile(uuid,uuid,uuid,text) to service_role;
