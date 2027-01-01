-- Phase 43: allowlisted platform control-plane configuration.
-- Platform operators configure tenant setup without receiving tenant membership
-- or shipment/document access. The HTTP layer checks PLATFORM_ADMIN_USER_IDS;
-- these RPCs are service_role-only and write an audit record atomically.

create or replace function public.platform_save_tenant_operational_profile(
 p_tenant_id uuid,p_actor_user_id uuid,p_legal_name text,p_country_code text,p_timezone text,
 p_preferred_language text,p_base_currency text,p_weight_unit text,p_volume_unit text,
 p_supported_document_types text[],p_supported_bill_types text[],p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_profile public.tenant_operational_profiles%rowtype;
begin
  perform 1 from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then
    raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then
    raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023';
  end if;
  if p_legal_name is null or length(trim(p_legal_name)) not between 1 and 200
    or p_country_code is null or p_country_code !~ '^[A-Z]{2}$'
    or p_timezone is null or length(trim(p_timezone)) not between 1 and 80
    or not exists(select 1 from pg_catalog.pg_timezone_names where name=trim(p_timezone))
    or p_preferred_language is distinct from 'en'
    or p_base_currency is null or p_base_currency !~ '^[A-Z]{3}$'
    or p_weight_unit is null or p_weight_unit not in ('kg','tonne','lb')
    or p_volume_unit is null or p_volume_unit not in ('cbm','m3','ft3')
    or p_supported_document_types is null or cardinality(p_supported_document_types)<1
    or not (p_supported_document_types <@ array['bill_of_lading','commercial_invoice','packing_list','cargo_manifest','delivery_order','certificate_of_origin']::text[])
    or p_supported_bill_types is null or cardinality(p_supported_bill_types)<1
    or not (p_supported_bill_types <@ array['master','house']::text[]) then
    raise exception 'INVALID_COMPANY_OPERATIONAL_PROFILE' using errcode='22023';
  end if;
  insert into public.tenant_operational_profiles(tenant_id,legal_name,country_code,timezone,preferred_language,base_currency,weight_unit,volume_unit,supported_document_types,supported_bill_types,updated_by,updated_at)
  values(p_tenant_id,trim(p_legal_name),p_country_code,trim(p_timezone),p_preferred_language,p_base_currency,p_weight_unit,p_volume_unit,p_supported_document_types,p_supported_bill_types,p_actor_user_id,now())
  on conflict(tenant_id) do update set legal_name=excluded.legal_name,country_code=excluded.country_code,timezone=excluded.timezone,
    preferred_language=excluded.preferred_language,base_currency=excluded.base_currency,weight_unit=excluded.weight_unit,
    volume_unit=excluded.volume_unit,supported_document_types=excluded.supported_document_types,
    supported_bill_types=excluded.supported_bill_types,updated_by=excluded.updated_by,updated_at=now()
  returning * into v_profile;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
  values(p_tenant_id,p_actor_user_id,'platform_support','platform.company_operational_profile_updated','tenant_operational_profile',p_tenant_id,trim(p_reason),
    jsonb_build_object('country_code',v_profile.country_code,'base_currency',v_profile.base_currency,
      'document_type_count',cardinality(v_profile.supported_document_types),'bill_type_count',cardinality(v_profile.supported_bill_types)));
  return jsonb_build_object('tenant_id',v_profile.tenant_id,'legal_name',v_profile.legal_name,'country_code',v_profile.country_code,
    'timezone',v_profile.timezone,'preferred_language',v_profile.preferred_language,'base_currency',v_profile.base_currency,
    'weight_unit',v_profile.weight_unit,'volume_unit',v_profile.volume_unit,
    'supported_document_types',to_jsonb(v_profile.supported_document_types),'supported_bill_types',to_jsonb(v_profile.supported_bill_types),
    'updated_at',v_profile.updated_at);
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
    if p_step_code='output_formats' and not exists(select 1 from public.tenant_output_profiles where tenant_id=p_tenant_id and is_active=true and is_published=true) then raise exception 'ONBOARDING_PUBLISHED_OUTPUT_PROFILE_REQUIRED' using errcode='55000'; end if;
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

revoke all on function public.platform_save_tenant_operational_profile(uuid,uuid,text,text,text,text,text,text,text,text[],text[],text) from public,anon,authenticated;
revoke all on function public.platform_set_tenant_onboarding_step(uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.platform_save_tenant_operational_profile(uuid,uuid,text,text,text,text,text,text,text,text[],text[],text) to service_role;
grant execute on function public.platform_set_tenant_onboarding_step(uuid,uuid,text,text,text,text) to service_role;
