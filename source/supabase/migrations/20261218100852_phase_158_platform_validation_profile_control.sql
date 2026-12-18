-- Phase 158: validation rules and confidence calibration are configured centrally.
-- The HTTP control-plane handler verifies the platform administrator before invoking
-- these service_role-only RPCs. Tenant members no longer manage validation profiles.

create or replace function public.platform_admin_save_validation_profile(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_profile_id uuid,
  p_name text,
  p_rules jsonb,
  p_publish boolean,
  p_reason text
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_profile public.tenant_validation_profiles%rowtype;
  v_version integer;
  v_rule jsonb;
  v_idx integer := 0;
  v_previous_id uuid;
begin
  perform 1 from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null then raise exception 'PLATFORM_ADMIN_REQUIRED' using errcode='42501'; end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then
    raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023';
  end if;
  if p_name is null or length(trim(p_name)) not between 1 and 120 then
    raise exception 'INVALID_VALIDATION_PROFILE_NAME' using errcode='22023';
  end if;
  if jsonb_typeof(p_rules) is distinct from 'array' or jsonb_array_length(p_rules)>500 then
    raise exception 'INVALID_VALIDATION_RULES' using errcode='22023';
  end if;
  for v_rule in select value from jsonb_array_elements(p_rules) loop
    v_idx:=v_idx+1;
    if jsonb_typeof(v_rule) is distinct from 'object'
      or coalesce(v_rule->>'field_name','') !~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,7}$'
      or coalesce(v_rule->>'rule_code','') not in ('required','pattern','enum','number_min','number_max','integer','date_iso','non_empty_array','weight_positive','package_count_positive')
      or coalesce(v_rule->>'severity','blocker') not in ('info','warning','blocker')
      or (v_rule ? 'enabled' and jsonb_typeof(v_rule->'enabled')<>'boolean')
      or (v_rule ? 'params' and jsonb_typeof(v_rule->'params')<>'object') then
      raise exception 'INVALID_VALIDATION_RULE_AT_INDEX_%',v_idx using errcode='22023';
    end if;
    if v_rule->>'rule_code'='pattern' and (length(coalesce(v_rule->'params'->>'pattern',''))>128 or coalesce(v_rule->'params'->>'pattern','') ~ '[()|\\]' or coalesce(v_rule->'params'->>'pattern','') ~ '\.\*') then
      raise exception 'INVALID_VALIDATION_PATTERN' using errcode='22023';
    end if;
    if v_rule->>'rule_code'='enum' then
      if jsonb_typeof(v_rule->'params'->'values') is distinct from 'array' or jsonb_array_length(v_rule->'params'->'values') not between 1 and 100 then
        raise exception 'INVALID_VALIDATION_ENUM' using errcode='22023';
      end if;
    end if;
    if v_rule->>'rule_code' in ('number_min','number_max') and coalesce(v_rule->'params'->>'value','') !~ '^-?[0-9]+(\.[0-9]+)?$' then
      raise exception 'INVALID_VALIDATION_NUMBER_PARAMETER' using errcode='22023';
    end if;
  end loop;
  if p_publish and not exists(select 1 from jsonb_array_elements(p_rules) as r(value) where r.value->>'rule_code'='required' and coalesce(r.value->>'enabled','true')='true') then
    raise exception 'VALIDATION_PROFILE_REQUIRES_REQUIRED_RULE' using errcode='22023';
  end if;
  if p_profile_id is not null then
    select id into v_previous_id from public.tenant_validation_profiles where id=p_profile_id and tenant_id=p_tenant_id for update;
    if not found then raise exception 'VALIDATION_PROFILE_NOT_FOUND' using errcode='P0002'; end if;
  end if;
  select coalesce(max(version),0)+1 into v_version from public.tenant_validation_profiles where tenant_id=p_tenant_id;
  insert into public.tenant_validation_profiles(tenant_id,name,version,rules,is_active,is_published,created_by,updated_by)
  values(p_tenant_id,trim(p_name),v_version,p_rules,false,false,p_actor_user_id,p_actor_user_id) returning * into v_profile;
  if p_publish then
    update public.tenant_validation_profiles set is_active=false where tenant_id=p_tenant_id and id<>v_profile.id and is_active=true;
    update public.tenant_validation_profiles set is_active=true,is_published=true,updated_at=now() where id=v_profile.id and tenant_id=p_tenant_id returning * into v_profile;
  end if;
  insert into public.platform_admin_audit(actor_user_id,action,target_type,target_id,reason,metadata)
  values(p_actor_user_id,'tenant.validation_profile_saved','tenant',p_tenant_id::text,trim(p_reason),
    jsonb_build_object('profile_id',v_profile.id,'version',v_profile.version,'rule_count',jsonb_array_length(v_profile.rules),'published',v_profile.is_published,'based_on_profile_id',v_previous_id));
  return jsonb_build_object('id',v_profile.id,'name',v_profile.name,'version',v_profile.version,'rules',v_profile.rules,'is_active',v_profile.is_active,'is_published',v_profile.is_published);
end;
$function$;

create or replace function public.platform_admin_record_calibration_evaluation(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_document_type text,
  p_field_name text,
  p_calibration_version text,
  p_sample_size integer,
  p_exact_matches integer,
  p_brier_score numeric,
  p_held_out boolean,
  p_calibration_bins jsonb,
  p_dataset_digest text,
  p_reason text
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare v_row public.extraction_calibration_evaluations%rowtype;
begin
  if not exists(select 1 from public.tenants where id=p_tenant_id) then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null then raise exception 'PLATFORM_ADMIN_REQUIRED' using errcode='42501'; end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023'; end if;
  if p_sample_size not between 1 and 5000 or p_exact_matches not between 0 and p_sample_size or p_brier_score not between 0 and 1
    or jsonb_typeof(p_calibration_bins) is distinct from 'array' or p_dataset_digest !~ '^[a-f0-9]{64}$' then
    raise exception 'INVALID_CALIBRATION_EVALUATION' using errcode='22023';
  end if;
  insert into public.extraction_calibration_evaluations(tenant_id,document_type,field_name,calibration_version,sample_size,exact_matches,brier_score,held_out,calibration_bins,dataset_digest,evaluated_by)
  values(p_tenant_id,p_document_type,p_field_name,p_calibration_version,p_sample_size,p_exact_matches,p_brier_score,p_held_out,p_calibration_bins,p_dataset_digest,p_actor_user_id)
  returning * into v_row;
  insert into public.platform_admin_audit(actor_user_id,action,target_type,target_id,reason,metadata)
  values(p_actor_user_id,'tenant.extraction_calibration_recorded','tenant',p_tenant_id::text,trim(p_reason),
    jsonb_build_object('evaluation_id',v_row.id,'document_type',v_row.document_type,'field_name',v_row.field_name,'sample_size',v_row.sample_size,'held_out',v_row.held_out,'dataset_digest',v_row.dataset_digest));
  return jsonb_build_object('id',v_row.id,'sample_size',v_row.sample_size,'exact_matches',v_row.exact_matches,'brier_score',v_row.brier_score,'held_out',v_row.held_out,'dataset_digest',v_row.dataset_digest,'evaluated_at',v_row.evaluated_at);
end;
$function$;

revoke all on function public.platform_admin_save_validation_profile(uuid,uuid,uuid,text,jsonb,boolean,text) from public,anon,authenticated;
revoke all on function public.platform_admin_record_calibration_evaluation(uuid,uuid,text,text,text,integer,integer,numeric,boolean,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.platform_admin_save_validation_profile(uuid,uuid,uuid,text,jsonb,boolean,text) to service_role;
grant execute on function public.platform_admin_record_calibration_evaluation(uuid,uuid,text,text,text,integer,integer,numeric,boolean,jsonb,text,text) to service_role;
