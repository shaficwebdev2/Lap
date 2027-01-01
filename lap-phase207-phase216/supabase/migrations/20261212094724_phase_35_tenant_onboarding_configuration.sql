-- Phase 35: tenant operational configuration and evidence-backed onboarding checklist.
-- No tenant data is exposed directly to the browser; the API uses the service role
-- after checking the caller's active membership and permission.

create table if not exists public.tenant_operational_profiles (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  legal_name text not null default '' check (length(legal_name) <= 200),
  country_code text not null default 'UG' check (country_code ~ '^[A-Z]{2}$'),
  timezone text not null default 'Africa/Kampala' check (length(timezone) between 1 and 80),
  preferred_language text not null default 'en' check (preferred_language = 'en'),
  base_currency text not null default 'UGX' check (base_currency ~ '^[A-Z]{3}$'),
  weight_unit text not null default 'kg' check (weight_unit in ('kg','tonne','lb')),
  volume_unit text not null default 'cbm' check (volume_unit in ('cbm','m3','ft3')),
  supported_document_types text[] not null default array['bill_of_lading','commercial_invoice','packing_list','cargo_manifest','delivery_order','certificate_of_origin']::text[],
  supported_bill_types text[] not null default array['master','house']::text[],
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_operational_profile_document_types_check check (
    supported_document_types <@ array['bill_of_lading','commercial_invoice','packing_list','cargo_manifest','delivery_order','certificate_of_origin']::text[]
  ),
  constraint tenant_operational_profile_bill_types_check check (
    supported_bill_types <@ array['master','house']::text[] and cardinality(supported_bill_types) > 0
  )
);

create table if not exists public.tenant_onboarding_steps (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  step_code text not null check (step_code in ('company_details','users_and_roles','document_intake','output_formats','sample_validation','customer_acceptance')),
  status text not null default 'pending' check (status in ('pending','in_progress','completed','blocked')),
  evidence_summary text check (evidence_summary is null or length(evidence_summary) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  completed_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id,step_code),
  constraint tenant_onboarding_completion_metadata_check check (
    (status = 'completed' and completed_at is not null and completed_by is not null and length(trim(coalesce(evidence_summary,''))) >= 10)
    or (status <> 'completed' and completed_at is null)
  )
);

alter table public.tenant_operational_profiles enable row level security;
alter table public.tenant_onboarding_steps enable row level security;
create policy tenant_operational_profiles_member_read on public.tenant_operational_profiles
  for select to authenticated using (app_private.is_active_tenant_member(tenant_id));
create policy tenant_onboarding_steps_member_read on public.tenant_onboarding_steps
  for select to authenticated using (app_private.is_active_tenant_member(tenant_id));
revoke all on public.tenant_operational_profiles from anon,authenticated;
revoke all on public.tenant_onboarding_steps from anon,authenticated;
grant select on public.tenant_operational_profiles, public.tenant_onboarding_steps to authenticated;

insert into public.permissions(code,description)
values ('company.settings.manage','Manage company operational settings and onboarding checklist')
on conflict(code) do nothing;
insert into public.role_permissions(role_id,permission_code)
select id,'company.settings.manage' from public.roles where scope='tenant' and code='company_admin'
on conflict do nothing;

create or replace function app_private.initialize_tenant_onboarding()
returns trigger language plpgsql security definer set search_path=''
as $function$
begin
  insert into public.tenant_operational_profiles(tenant_id,legal_name) values(new.id,new.name) on conflict(tenant_id) do nothing;
  insert into public.tenant_onboarding_steps(tenant_id,step_code)
  values
    (new.id,'company_details'),(new.id,'users_and_roles'),(new.id,'document_intake'),
    (new.id,'output_formats'),(new.id,'sample_validation'),(new.id,'customer_acceptance')
  on conflict(tenant_id,step_code) do nothing;
  return new;
end;
$function$;
revoke all on function app_private.initialize_tenant_onboarding() from public,anon,authenticated;
drop trigger if exists tenants_initialize_onboarding on public.tenants;
create trigger tenants_initialize_onboarding after insert on public.tenants
for each row execute function app_private.initialize_tenant_onboarding();

-- Backfill tenants created before this phase.
insert into public.tenant_operational_profiles(tenant_id,legal_name)
select id,name from public.tenants on conflict(tenant_id) do nothing;
insert into public.tenant_onboarding_steps(tenant_id,step_code)
select t.id,s.step_code from public.tenants t cross join (values
 ('company_details'),('users_and_roles'),('document_intake'),('output_formats'),('sample_validation'),('customer_acceptance')
) as s(step_code) on conflict(tenant_id,step_code) do nothing;

create or replace function public.review_save_tenant_operational_profile(
 p_tenant_id uuid,p_actor_user_id uuid,p_legal_name text,p_country_code text,p_timezone text,
 p_preferred_language text,p_base_currency text,p_weight_unit text,p_volume_unit text,
 p_supported_document_types text[],p_supported_bill_types text[]
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_profile public.tenant_operational_profiles%rowtype;
begin
  perform 1 from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'company.settings.manage') then
    raise exception 'COMPANY_SETTINGS_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_legal_name is null or length(trim(p_legal_name)) not between 1 and 200
    or p_country_code is null or p_country_code !~ '^[A-Z]{2}$'
    or p_timezone is null or length(trim(p_timezone)) not between 1 and 80
    or not exists(select 1 from pg_catalog.pg_timezone_names where name=trim(p_timezone))
    or p_preferred_language is distinct from 'en'
    or p_base_currency is null or p_base_currency !~ '^[A-Z]{3}$'
    or p_weight_unit is null or p_weight_unit not in ('kg','tonne','lb') or p_volume_unit is null or p_volume_unit not in ('cbm','m3','ft3')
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
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
  values(p_tenant_id,p_actor_user_id,'user','company.operational_profile_updated','tenant_operational_profile',p_tenant_id,
    jsonb_build_object('country_code',v_profile.country_code,'base_currency',v_profile.base_currency,
      'document_type_count',cardinality(v_profile.supported_document_types),'bill_type_count',cardinality(v_profile.supported_bill_types)));
  return jsonb_build_object('tenant_id',v_profile.tenant_id,'legal_name',v_profile.legal_name,'country_code',v_profile.country_code,
    'timezone',v_profile.timezone,'preferred_language',v_profile.preferred_language,'base_currency',v_profile.base_currency,
    'weight_unit',v_profile.weight_unit,'volume_unit',v_profile.volume_unit,
    'supported_document_types',to_jsonb(v_profile.supported_document_types),'supported_bill_types',to_jsonb(v_profile.supported_bill_types),
    'updated_at',v_profile.updated_at);
end;
$function$;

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

revoke all on function public.review_save_tenant_operational_profile(uuid,uuid,text,text,text,text,text,text,text,text[],text[]) from public,anon,authenticated;
revoke all on function public.review_set_tenant_onboarding_step(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.review_save_tenant_operational_profile(uuid,uuid,text,text,text,text,text,text,text,text[],text[]) to service_role;
grant execute on function public.review_set_tenant_onboarding_step(uuid,uuid,text,text,text) to service_role;
