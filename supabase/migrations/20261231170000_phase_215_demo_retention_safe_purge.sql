begin;

alter table public.platform_demo_workspaces
  add column if not exists purged_at timestamptz,
  add column if not exists purge_reason text,
  add column if not exists purge_started_at timestamptz,
  add column if not exists purge_lease_token text,
  add column if not exists purge_lease_expires_at timestamptz;
alter table public.platform_demo_workspaces
  drop constraint if exists demo_workspace_purge_reason_consistency;
alter table public.platform_demo_workspaces
  add constraint demo_workspace_purge_reason_consistency
  check ((purged_at is null and purge_reason is null) or (purged_at is not null and purge_reason is not null));
alter table public.platform_demo_workspaces
  drop constraint if exists demo_workspace_purge_lease_consistency;
alter table public.platform_demo_workspaces
  add constraint demo_workspace_purge_lease_consistency
  check ((purge_lease_token is null and purge_lease_expires_at is null) or (purge_lease_token is not null and purge_lease_expires_at is not null));

create table if not exists public.platform_demo_purge_audit (
  id uuid primary key default gen_random_uuid(),
  demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
  prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  reason text not null check (length(btrim(reason)) between 10 and 500),
  manifest_digest text not null check (manifest_digest ~ '^[a-f0-9]{32}$'),
  document_count integer not null check (document_count>=0),
  processing_job_count integer not null check (processing_job_count>=0),
  processing_run_count integer not null check (processing_run_count>=0),
  field_decision_count integer not null check (field_decision_count>=0),
  output_profile_count integer not null check (output_profile_count>=0),
  output_preview_count integer not null check (output_preview_count>=0),
  page_preview_count integer not null check (page_preview_count>=0),
  storage_object_count integer not null check (storage_object_count>=0),
  purged_at timestamptz not null default now(),
  unique(demo_workspace_id)
);
alter table public.platform_demo_purge_audit enable row level security;
revoke all on public.platform_demo_purge_audit from anon,authenticated;
grant select,insert on public.platform_demo_purge_audit to service_role;

create or replace function public.platform_get_demo_purge_manifest(p_demo_workspace_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare
  v_workspace public.platform_demo_workspaces%rowtype;
  v_company_name text;
  v_consent_status text;
  v_consent_expires_at timestamptz;
  v_blockers text[]:=array[]::text[];
  v_storage_keys text[]:=array[]::text[];
  v_document_count integer:=0;
  v_job_count integer:=0;
  v_run_count integer:=0;
  v_decision_count integer:=0;
  v_profile_count integer:=0;
  v_output_count integer:=0;
  v_page_count integer:=0;
  v_event_count integer:=0;
  v_digest text;
begin
  select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id;
  if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
  select p.company_name,c.status,c.expires_at into v_company_name,v_consent_status,v_consent_expires_at
    from public.platform_prospects p join public.platform_prospect_consents c on c.id=v_workspace.consent_id
    where p.id=v_workspace.prospect_id;
  if v_company_name is null then raise exception 'DEMO_PURGE_SCOPE_LOOKUP_FAILED' using errcode='55000'; end if;

  select count(*) into v_document_count from public.platform_demo_documents where demo_workspace_id=p_demo_workspace_id;
  select count(*) into v_job_count from public.platform_demo_processing_jobs where demo_workspace_id=p_demo_workspace_id;
  select count(*) into v_run_count from public.platform_demo_processing_runs where demo_workspace_id=p_demo_workspace_id;
  select count(*) into v_decision_count from public.platform_demo_field_decisions where demo_workspace_id=p_demo_workspace_id;
  select count(*) into v_profile_count from public.platform_demo_output_profiles where demo_workspace_id=p_demo_workspace_id;
  select count(*) into v_output_count from public.platform_demo_output_previews where demo_workspace_id=p_demo_workspace_id;
  select count(*) into v_page_count from public.platform_demo_document_page_previews where demo_workspace_id=p_demo_workspace_id;
  select count(*) into v_event_count from public.platform_demo_document_events where demo_workspace_id=p_demo_workspace_id;

  select coalesce(array_agg(distinct storage_key order by storage_key),array[]::text[]) into v_storage_keys
  from (
    select d.storage_key from public.platform_demo_documents d where d.demo_workspace_id=p_demo_workspace_id
    union all select pg.storage_key from public.platform_demo_document_page_previews pg where pg.demo_workspace_id=p_demo_workspace_id
    union all select op.xsd_storage_object_key from public.platform_demo_output_profiles op where op.demo_workspace_id=p_demo_workspace_id and op.xsd_storage_object_key is not null
  ) objects;
  v_digest:=md5(coalesce(array_to_string(v_storage_keys,E'\n'),'')||'|'||concat_ws('|',v_document_count,v_job_count,v_run_count,v_decision_count,v_profile_count,v_output_count,v_page_count,v_event_count));

  if v_workspace.purged_at is not null then
    return jsonb_build_object('demo_workspace_id',p_demo_workspace_id,'company_name',v_company_name,'already_purged',true,
      'can_purge',true,'already_purged',true,'purge_in_progress',false,'blockers',array[]::text[],'storage_keys',array[]::text[],'manifest_digest',v_digest,
      'document_count',0,'processing_job_count',0,'processing_run_count',0,'field_decision_count',0,
      'output_profile_count',0,'output_preview_count',0,'page_preview_count',0,'document_event_count',0,'storage_object_count',0);
  end if;
  if v_workspace.legal_hold then v_blockers:=array_append(v_blockers,'LEGAL_HOLD_ACTIVE'); end if;
  if v_workspace.status not in ('paused','closed','expired') then v_blockers:=array_append(v_blockers,'DEMO_WORKSPACE_MUST_BE_PAUSED_CLOSED_OR_EXPIRED'); end if;
  if v_consent_status='active' and (v_consent_expires_at is null or v_consent_expires_at>now()) then v_blockers:=array_append(v_blockers,'PROSPECT_CONSENT_MUST_BE_WITHDRAWN_OR_EXPIRED'); end if;
  return jsonb_build_object('demo_workspace_id',p_demo_workspace_id,'company_name',v_company_name,'already_purged',false,
    'can_purge',cardinality(v_blockers)=0,'purge_in_progress',v_workspace.purge_lease_token is not null and v_workspace.purge_lease_expires_at>now(),
    'purge_lease_expires_at',case when v_workspace.purge_lease_expires_at>now() then v_workspace.purge_lease_expires_at else null end,
    'blockers',v_blockers,'storage_keys',v_storage_keys,'manifest_digest',v_digest,
    'document_count',v_document_count,'processing_job_count',v_job_count,'processing_run_count',v_run_count,
    'field_decision_count',v_decision_count,'output_profile_count',v_profile_count,'output_preview_count',v_output_count,
    'page_preview_count',v_page_count,'document_event_count',v_event_count,'storage_object_count',cardinality(v_storage_keys));
end;
$function$;

create or replace function public.platform_begin_demo_purge(p_demo_workspace_id uuid,p_typed_company_name text)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;v_manifest jsonb;v_token text;
begin
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 v_manifest:=public.platform_get_demo_purge_manifest(p_demo_workspace_id);
 if coalesce((v_manifest->>'already_purged')::boolean,false) then return v_manifest; end if;
 if p_typed_company_name is null or btrim(p_typed_company_name)<>v_manifest->>'company_name' then raise exception 'DEMO_PURGE_COMPANY_NAME_MISMATCH' using errcode='22023'; end if;
 if not coalesce((v_manifest->>'can_purge')::boolean,false) then raise exception 'DEMO_PURGE_BLOCKED' using errcode='55000',detail=(v_manifest->'blockers')::text; end if;
 if v_workspace.purge_lease_token is not null and v_workspace.purge_lease_expires_at>now() then
   v_token:=v_workspace.purge_lease_token;
 else
   v_token:=gen_random_uuid()::text;
   update public.platform_demo_workspaces set purge_started_at=coalesce(purge_started_at,now()),purge_lease_token=v_token,
     purge_lease_expires_at=now()+interval '15 minutes',updated_at=now() where id=p_demo_workspace_id;
 end if;
 return v_manifest||jsonb_build_object('purge_lease_token',v_token,'purge_in_progress',true);
end;
$function$;

create or replace function public.platform_finalize_demo_purge(
  p_actor_user_id uuid,p_demo_workspace_id uuid,p_typed_company_name text,p_reason text,p_manifest_digest text,p_purge_lease_token text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
  v_workspace public.platform_demo_workspaces%rowtype;
  v_manifest jsonb;
  v_company_name text;
  v_document_count integer;
  v_job_count integer;
  v_run_count integer;
  v_decision_count integer;
  v_profile_count integer;
  v_output_count integer;
  v_page_count integer;
  v_storage_count integer;
begin
  if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id and deleted_at is null) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 10 and 500 then raise exception 'DEMO_PURGE_REASON_REQUIRED' using errcode='22023'; end if;
  select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
  if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
  if p_purge_lease_token is null or v_workspace.purge_lease_token is distinct from p_purge_lease_token or v_workspace.purge_lease_expires_at<=now() then raise exception 'DEMO_PURGE_LEASE_EXPIRED' using errcode='55000'; end if;
  v_manifest:=public.platform_get_demo_purge_manifest(p_demo_workspace_id);
  if coalesce((v_manifest->>'already_purged')::boolean,false) then return jsonb_build_object('already_purged',true,'demo_workspace_id',p_demo_workspace_id); end if;
  if not coalesce((v_manifest->>'can_purge')::boolean,false) then raise exception 'DEMO_PURGE_BLOCKED' using errcode='55000',detail=(v_manifest->'blockers')::text; end if;
  v_company_name:=v_manifest->>'company_name';
  if p_typed_company_name is null or btrim(p_typed_company_name)<>v_company_name then raise exception 'DEMO_PURGE_COMPANY_NAME_MISMATCH' using errcode='22023'; end if;
  if p_manifest_digest is null or p_manifest_digest<>v_manifest->>'manifest_digest' then raise exception 'DEMO_PURGE_MANIFEST_CHANGED' using errcode='40001'; end if;
  v_document_count:=(v_manifest->>'document_count')::integer;
  v_job_count:=(v_manifest->>'processing_job_count')::integer;
  v_run_count:=(v_manifest->>'processing_run_count')::integer;
  v_decision_count:=(v_manifest->>'field_decision_count')::integer;
  v_profile_count:=(v_manifest->>'output_profile_count')::integer;
  v_output_count:=(v_manifest->>'output_preview_count')::integer;
  v_page_count:=(v_manifest->>'page_preview_count')::integer;
  v_storage_count:=(v_manifest->>'storage_object_count')::integer;

  -- Explicit child-first deletion respects all existing ON DELETE RESTRICT FKs.
  delete from public.platform_demo_field_decisions where demo_workspace_id=p_demo_workspace_id;
  delete from public.platform_demo_output_previews where demo_workspace_id=p_demo_workspace_id;
  delete from public.platform_demo_document_page_previews where demo_workspace_id=p_demo_workspace_id;
  delete from public.platform_demo_processing_runs where demo_workspace_id=p_demo_workspace_id;
  delete from public.platform_demo_processing_jobs where demo_workspace_id=p_demo_workspace_id;
  delete from public.platform_demo_output_profiles where demo_workspace_id=p_demo_workspace_id;
  delete from public.platform_demo_document_events where demo_workspace_id=p_demo_workspace_id;
  delete from public.platform_demo_documents where demo_workspace_id=p_demo_workspace_id;
  delete from public.platform_demo_workspace_events where demo_workspace_id=p_demo_workspace_id;

  insert into public.platform_demo_purge_audit(demo_workspace_id,prospect_id,actor_user_id,reason,manifest_digest,
    document_count,processing_job_count,processing_run_count,field_decision_count,output_profile_count,
    output_preview_count,page_preview_count,storage_object_count)
  values(p_demo_workspace_id,v_workspace.prospect_id,p_actor_user_id,btrim(p_reason),p_manifest_digest,
    v_document_count,v_job_count,v_run_count,v_decision_count,v_profile_count,v_output_count,v_page_count,v_storage_count);
  update public.platform_demo_workspaces set status='closed',closed_at=coalesce(closed_at,now()),purged_at=now(),
    purge_reason=btrim(p_reason),purge_lease_token=null,purge_lease_expires_at=null,updated_at=now() where id=p_demo_workspace_id;
  return jsonb_build_object('demo_workspace_id',p_demo_workspace_id,'purged',true,'document_count',v_document_count,
    'processing_job_count',v_job_count,'processing_run_count',v_run_count,'field_decision_count',v_decision_count,
    'output_profile_count',v_profile_count,'output_preview_count',v_output_count,'page_preview_count',v_page_count,
    'storage_object_count',v_storage_count,'minimal_audit_retained',true,'usage_aggregate_retained',true,
    'consent_history_retained',true,'conversion_history_retained',true);
end;
$function$;

-- Conversion reuses an existing confirmed owner account. It must not leave the
-- membership locked behind a temporary-password step because no temporary
-- password is issued in this flow.
create or replace function public.platform_convert_demo_prospect(
 p_actor_user_id uuid,p_demo_workspace_id uuid,p_owner_user_id uuid,p_tenant_name text,p_tenant_slug text,
 p_conversion_reason text,p_configuration_transfer_authorized boolean,p_document_transfer_authorized boolean
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;v_prospect public.platform_prospects%rowtype;v_tenant jsonb;v_conversion public.platform_demo_conversions%rowtype;
begin
 if p_actor_user_id is null or p_owner_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id and deleted_at is null) or not exists(select 1 from auth.users where id=p_owner_user_id and email_confirmed_at is not null and deleted_at is null) then raise exception 'CONVERSION_ACTOR_AND_CONFIRMED_OWNER_REQUIRED' using errcode='42501'; end if;
 if p_conversion_reason is null or length(btrim(p_conversion_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023'; end if;
 if coalesce(p_configuration_transfer_authorized,false) or coalesce(p_document_transfer_authorized,false) then raise exception 'SEPARATE_TRANSFER_WORKFLOW_NOT_IMPLEMENTED' using errcode='55000'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 if v_workspace.status not in ('ready','paused','closed','expired') then raise exception 'DEMO_WORKSPACE_NOT_CONVERTIBLE' using errcode='55000'; end if;
 if v_workspace.legal_hold then raise exception 'DEMO_LEGAL_HOLD_BLOCKS_CONVERSION' using errcode='55000'; end if;
 select * into v_prospect from public.platform_prospects where id=v_workspace.prospect_id for update;
 if not found then raise exception 'PROSPECT_NOT_FOUND' using errcode='P0002'; end if;
 if exists(select 1 from public.platform_demo_conversions where prospect_id=v_prospect.id) then raise exception 'PROSPECT_ALREADY_CONVERTED' using errcode='23505'; end if;
 v_tenant:=public.platform_create_tenant_with_owner(p_actor_user_id,p_owner_user_id,p_tenant_name,p_tenant_slug,p_conversion_reason);
 perform public.platform_save_tenant_operational_profile((v_tenant->>'tenant_id')::uuid,p_actor_user_id,p_tenant_name,'UG','Africa/Kampala','en','UGX','kg','cbm',
   array['bill_of_lading','commercial_invoice','packing_list','cargo_manifest','delivery_order','certificate_of_origin']::text[],array['master','house']::text[],p_conversion_reason);
 perform public.platform_set_tenant_intake_preference((v_tenant->>'tenant_id')::uuid,p_actor_user_id,'manual');
 insert into public.platform_demo_conversions(prospect_id,demo_workspace_id,tenant_id,owner_user_id,converted_by,configuration_transfer_authorized,document_transfer_authorized)
 values(v_prospect.id,v_workspace.id,(v_tenant->>'tenant_id')::uuid,p_owner_user_id,p_actor_user_id,false,false) returning * into v_conversion;
 update public.tenant_memberships set must_change_password=false,password_changed_at=now()
   where tenant_id=v_conversion.tenant_id and user_id=p_owner_user_id and must_change_password=true;
 v_tenant:=v_tenant||jsonb_build_object('initial_password_change_required',false);
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(v_conversion.tenant_id,p_actor_user_id,'platform_support','account.existing_owner_reused','tenant_membership',v_conversion.tenant_id,btrim(p_conversion_reason),
   jsonb_build_object('initial_password_change_required',false,'owner_account_type','existing_confirmed_account'));
 update public.platform_prospects set pipeline_status='converted',converted_tenant_id=v_conversion.tenant_id,updated_at=now() where id=v_prospect.id;
 update public.platform_demo_workspaces set status='closed',closed_at=coalesce(closed_at,now()),updated_at=now() where id=v_workspace.id and status<>'closed';
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata)
 values(v_workspace.id,v_prospect.id,p_actor_user_id,'prospect_converted',v_conversion.id,
   jsonb_build_object('tenant_id',v_conversion.tenant_id,'configuration_transfer_authorized',false,'document_transfer_authorized',false,'demo_documents_transferred',false));
 return jsonb_build_object('conversion_id',v_conversion.id,'tenant',v_tenant,'demo_documents_transferred',false,'configuration_transferred',false,
   'initial_password_change_required',false);
end;
$function$;

create or replace function public.platform_convert_demo_prospect_by_email(
 p_actor_user_id uuid,p_demo_workspace_id uuid,p_owner_email text,p_tenant_name text,p_tenant_slug text,p_conversion_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_owner_user_id uuid;
begin
 if p_owner_email is null or length(btrim(p_owner_email))>254 or btrim(p_owner_email)!~* '^[A-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then raise exception 'INVALID_OWNER_EMAIL' using errcode='22023'; end if;
 select id into v_owner_user_id from auth.users where lower(email)=lower(btrim(p_owner_email)) and email_confirmed_at is not null and deleted_at is null;
 if v_owner_user_id is null then raise exception 'CONFIRMED_OWNER_EMAIL_REQUIRED' using errcode='55000'; end if;
 return public.platform_convert_demo_prospect(p_actor_user_id,p_demo_workspace_id,v_owner_user_id,p_tenant_name,p_tenant_slug,p_conversion_reason,false,false);
end;
$function$;
revoke all on function public.platform_convert_demo_prospect(uuid,uuid,uuid,text,text,text,boolean,boolean) from public,anon,authenticated;
revoke all on function public.platform_convert_demo_prospect_by_email(uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.platform_convert_demo_prospect(uuid,uuid,uuid,text,text,text,boolean,boolean) to service_role;
grant execute on function public.platform_convert_demo_prospect_by_email(uuid,uuid,text,text,text,text) to service_role;

create or replace function public.platform_set_demo_legal_hold(p_actor_user_id uuid,p_demo_workspace_id uuid,p_enabled boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id and deleted_at is null) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 if p_enabled is null or p_reason is null or length(btrim(p_reason)) not between 3 and 1000 then raise exception 'DEMO_LEGAL_HOLD_REASON_REQUIRED' using errcode='22023'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 if v_workspace.purged_at is not null then raise exception 'DEMO_WORKSPACE_ALREADY_PURGED' using errcode='55000'; end if;
 if p_enabled and v_workspace.purge_lease_token is not null and v_workspace.purge_lease_expires_at>now() then raise exception 'DEMO_PURGE_IN_PROGRESS' using errcode='55000'; end if;
 update public.platform_demo_workspaces set legal_hold=p_enabled,updated_at=now() where id=p_demo_workspace_id returning * into v_workspace;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,metadata)
 values(v_workspace.id,v_workspace.prospect_id,p_actor_user_id,'legal_hold_set',jsonb_build_object('enabled',p_enabled,'reason',btrim(p_reason),'status',v_workspace.status));
 return jsonb_build_object('workspace_id',v_workspace.id,'status',v_workspace.status,'legal_hold',v_workspace.legal_hold);
end;
$function$;

revoke all on function public.platform_get_demo_purge_manifest(uuid) from public,anon,authenticated;
revoke all on function public.platform_begin_demo_purge(uuid,text) from public,anon,authenticated;
revoke all on function public.platform_finalize_demo_purge(uuid,uuid,text,text,text,text) from public,anon,authenticated;
revoke all on function public.platform_set_demo_legal_hold(uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.platform_get_demo_purge_manifest(uuid) to service_role;
grant execute on function public.platform_begin_demo_purge(uuid,text) to service_role;
grant execute on function public.platform_finalize_demo_purge(uuid,uuid,text,text,text,text) to service_role;
grant execute on function public.platform_set_demo_legal_hold(uuid,uuid,boolean,text) to service_role;

commit;
