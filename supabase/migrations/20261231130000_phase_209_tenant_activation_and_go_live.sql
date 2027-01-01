begin;

-- Explicit two-stage tenant lifecycle. Activation provisions operational access;
-- Go Live requires a published CSV profile, an approved-and-exported sample,
-- and recorded customer acceptance. ASYCUDA XML is deliberately not required.
alter table public.tenants
  add column if not exists go_live_at timestamptz;

create table if not exists public.tenant_customer_acceptances (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  customer_name text not null check (length(trim(customer_name)) between 2 and 160),
  customer_role text not null check (length(trim(customer_role)) between 2 and 120),
  acceptance_method text not null check (acceptance_method in ('email','signed_document','recorded_call','meeting')),
  evidence_reference text not null check (length(trim(evidence_reference)) between 3 and 500),
  accepted_at timestamptz not null default now(),
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (tenant_id,id)
);
create index if not exists tenant_customer_acceptances_latest_idx
  on public.tenant_customer_acceptances(tenant_id, accepted_at desc);
alter table public.tenant_customer_acceptances enable row level security;
revoke all on public.tenant_customer_acceptances from anon, authenticated;
grant select, insert on public.tenant_customer_acceptances to service_role;

create or replace function public.platform_get_tenant_readiness(p_tenant_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare
  v_tenant public.tenants%rowtype;
  v_profile_ready boolean;
  v_admin_ready boolean;
  v_intake_ready boolean;
  v_csv_ready boolean;
  v_sample_ready boolean;
  v_acceptance_ready boolean;
  v_activation_blockers jsonb := '[]'::jsonb;
  v_go_live_blockers jsonb := '[]'::jsonb;
  v_stage text;
begin
  select * into v_tenant from public.tenants where id=p_tenant_id;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;

  select exists(select 1 from public.tenant_operational_profiles p
    where p.tenant_id=p_tenant_id and length(trim(p.legal_name)) between 1 and 200)
    into v_profile_ready;
  select exists(select 1 from public.tenant_memberships m
    join public.membership_roles mr on mr.tenant_id=m.tenant_id and mr.membership_id=m.id
    join public.roles r on r.id=mr.role_id
    where m.tenant_id=p_tenant_id and m.status='active' and r.scope='tenant' and r.code='company_admin')
    into v_admin_ready;
  select exists(select 1 from public.integrations i
    where i.tenant_id=p_tenant_id and i.status='active' and i.channel in ('manual','email','whatsapp'))
    into v_intake_ready;
  select exists(select 1 from public.tenant_output_profiles p
    where p.tenant_id=p_tenant_id and p.target_system='generic' and p.message_type='custom'
      and p.is_active=true and p.is_published=true and jsonb_array_length(p.csv_columns)>0)
    into v_csv_ready;
  select exists(
    select 1 from public.outputs o
    join public.shipments s on s.id=o.shipment_id and s.tenant_id=o.tenant_id
    join public.tenant_output_profiles p on p.id=o.output_profile_id and p.tenant_id=o.tenant_id
    where o.tenant_id=p_tenant_id and o.output_type='csv' and p.target_system='generic'
      and p.message_type='custom' and p.is_active=true and p.is_published=true
      and s.state='output_generated'
      and exists(select 1 from public.review_decision_history d
        where d.tenant_id=s.tenant_id and d.shipment_id=s.id
          and d.revision_number=s.current_revision and d.decision='approved')
  ) into v_sample_ready;
  select exists(select 1 from public.tenant_customer_acceptances a where a.tenant_id=p_tenant_id)
    into v_acceptance_ready;

  if not v_profile_ready then v_activation_blockers:=v_activation_blockers||jsonb_build_array('Complete the company legal name and operational profile.'); end if;
  if not v_admin_ready then v_activation_blockers:=v_activation_blockers||jsonb_build_array('Create or activate a company administrator account.'); end if;
  if not v_intake_ready then v_activation_blockers:=v_activation_blockers||jsonb_build_array('Configure at least one intake method: manual upload, email, or WhatsApp.'); end if;
  if not v_csv_ready then v_go_live_blockers:=v_go_live_blockers||jsonb_build_array('Publish a tested CSV output profile.'); end if;
  if not v_sample_ready then v_go_live_blockers:=v_go_live_blockers||jsonb_build_array('Review and export a sample shipment using the published CSV profile.'); end if;
  if not v_acceptance_ready then v_go_live_blockers:=v_go_live_blockers||jsonb_build_array('Record customer acceptance and its evidence reference.'); end if;

  v_stage:=case when v_tenant.status='suspended' then 'suspended'
    when v_tenant.go_live_at is not null then 'live'
    when v_tenant.status='active' then 'setting_up' else 'pending' end;
  return jsonb_build_object(
    'tenant_id',v_tenant.id,'name',v_tenant.name,'slug',v_tenant.slug,'status',v_tenant.status,
    'stage',v_stage,'created_at',v_tenant.created_at,'updated_at',v_tenant.updated_at,'go_live_at',v_tenant.go_live_at,
    'activation_ready',jsonb_array_length(v_activation_blockers)=0,
    'go_live_ready',jsonb_array_length(v_go_live_blockers)=0,
    'checks',jsonb_build_object('company_profile',v_profile_ready,'company_admin',v_admin_ready,
      'intake_method',v_intake_ready,'published_csv',v_csv_ready,'reviewed_exported_sample',v_sample_ready,
      'customer_acceptance',v_acceptance_ready),
    'activation_blockers',v_activation_blockers,'go_live_blockers',v_go_live_blockers,
    'next_action',case when v_tenant.status='pending' then 'Activate company'
      when v_tenant.status='suspended' then 'Review suspension and reactivate'
      when v_tenant.go_live_at is not null then 'Company is live'
      when jsonb_array_length(v_go_live_blockers)>0 then v_go_live_blockers->>0
      else 'Mark company live' end
  );
end;
$function$;

create or replace function public.platform_list_tenant_readiness()
returns setof jsonb language sql stable security definer set search_path=''
as $function$
  select public.platform_get_tenant_readiness(t.id)
  from public.tenants t order by t.created_at desc, t.id;
$function$;

create or replace function public.platform_activate_tenant(
  p_tenant_id uuid,p_actor_user_id uuid,p_intake_method text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_tenant public.tenants%rowtype; v_readiness jsonb; v_integration_id uuid;
begin
  if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id and deleted_at is null) then
    raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';
  end if;
  if p_intake_method is null or p_intake_method not in ('manual','email','whatsapp') then raise exception 'INVALID_TENANT_INTAKE_METHOD' using errcode='22023'; end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_STATUS_REASON_REQUIRED' using errcode='22023'; end if;
  select * into v_tenant from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if v_tenant.status<>'pending' then raise exception 'TENANT_NOT_PENDING_ACTIVATION' using errcode='55000'; end if;

  if p_intake_method='manual' then
    v_integration_id:=public.ensure_manual_upload_integration(p_tenant_id);
  elsif not exists(select 1 from public.integrations i where i.tenant_id=p_tenant_id and i.channel=p_intake_method and i.status='active') then
    raise exception 'TENANT_INTAKE_INTEGRATION_NOT_READY' using errcode='55000';
  end if;

  v_readiness:=public.platform_get_tenant_readiness(p_tenant_id);
  if not coalesce((v_readiness->>'activation_ready')::boolean,false) then
    raise exception 'TENANT_ACTIVATION_READINESS_INCOMPLETE' using errcode='55000', detail=(v_readiness->'activation_blockers')::text;
  end if;
  update public.tenants set status='active',updated_at=now() where id=p_tenant_id returning * into v_tenant;
  insert into public.tenant_onboarding_steps(tenant_id,step_code,status,evidence_summary,updated_by,completed_by,completed_at)
  values
    (p_tenant_id,'company_details','completed','Company profile verified during platform activation.',p_actor_user_id,p_actor_user_id,now()),
    (p_tenant_id,'users_and_roles','completed','An active company administrator membership and role were verified.',p_actor_user_id,p_actor_user_id,now()),
    (p_tenant_id,'document_intake','completed','An active intake method was verified: '||p_intake_method||'.',p_actor_user_id,p_actor_user_id,now())
  on conflict(tenant_id,step_code) do update set status='completed',evidence_summary=excluded.evidence_summary,
    updated_by=excluded.updated_by,completed_by=excluded.completed_by,completed_at=excluded.completed_at,updated_at=now();
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
  values(p_tenant_id,p_actor_user_id,'platform_support','platform.tenant_activated','tenant',p_tenant_id,trim(p_reason),
    jsonb_build_object('intake_method',p_intake_method,'manual_integration_id',v_integration_id,'previous_status','pending','new_status','active'));
  return jsonb_build_object('tenant_id',v_tenant.id,'status',v_tenant.status,'activated_at',v_tenant.updated_at,
    'intake_method',p_intake_method,'readiness',public.platform_get_tenant_readiness(p_tenant_id));
end;
$function$;

create or replace function public.platform_record_tenant_customer_acceptance(
  p_tenant_id uuid,p_actor_user_id uuid,p_customer_name text,p_customer_role text,
  p_acceptance_method text,p_evidence_reference text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_tenant public.tenants%rowtype; v_acceptance public.tenant_customer_acceptances%rowtype;
begin
  if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id and deleted_at is null) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
  if p_customer_name is null or length(trim(p_customer_name)) not between 2 and 160
    or p_customer_role is null or length(trim(p_customer_role)) not between 2 and 120
    or p_acceptance_method not in ('email','signed_document','recorded_call','meeting')
    or p_evidence_reference is null or length(trim(p_evidence_reference)) not between 3 and 500 then
    raise exception 'INVALID_CUSTOMER_ACCEPTANCE_EVIDENCE' using errcode='22023';
  end if;
  select * into v_tenant from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if v_tenant.status<>'active' then raise exception 'ACTIVE_TENANT_REQUIRED' using errcode='55000'; end if;
  if v_tenant.go_live_at is not null then raise exception 'TENANT_ALREADY_LIVE' using errcode='55000'; end if;
  insert into public.tenant_customer_acceptances(tenant_id,customer_name,customer_role,acceptance_method,evidence_reference,recorded_by)
  values(p_tenant_id,trim(p_customer_name),trim(p_customer_role),p_acceptance_method,trim(p_evidence_reference),p_actor_user_id)
  returning * into v_acceptance;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
  values(p_tenant_id,p_actor_user_id,'platform_support','platform.customer_acceptance_recorded','tenant_customer_acceptance',v_acceptance.id,
    jsonb_build_object('acceptance_method',v_acceptance.acceptance_method,'evidence_reference',v_acceptance.evidence_reference,'customer_role',v_acceptance.customer_role));
  return jsonb_build_object('id',v_acceptance.id,'tenant_id',v_acceptance.tenant_id,'customer_name',v_acceptance.customer_name,
    'customer_role',v_acceptance.customer_role,'acceptance_method',v_acceptance.acceptance_method,
    'evidence_reference',v_acceptance.evidence_reference,'accepted_at',v_acceptance.accepted_at);
end;
$function$;

create or replace function public.platform_mark_tenant_live(
  p_tenant_id uuid,p_actor_user_id uuid,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_tenant public.tenants%rowtype; v_readiness jsonb; v_acceptance public.tenant_customer_acceptances%rowtype;
begin
  if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id and deleted_at is null) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_STATUS_REASON_REQUIRED' using errcode='22023'; end if;
  select * into v_tenant from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if v_tenant.status<>'active' then raise exception 'ACTIVE_TENANT_REQUIRED' using errcode='55000'; end if;
  if v_tenant.go_live_at is not null then raise exception 'TENANT_ALREADY_LIVE' using errcode='55000'; end if;
  v_readiness:=public.platform_get_tenant_readiness(p_tenant_id);
  if not coalesce((v_readiness->>'go_live_ready')::boolean,false) then
    raise exception 'TENANT_GO_LIVE_READINESS_INCOMPLETE' using errcode='55000', detail=(v_readiness->'go_live_blockers')::text;
  end if;
  select * into v_acceptance from public.tenant_customer_acceptances
    where tenant_id=p_tenant_id order by accepted_at desc,created_at desc limit 1;
  if not found then raise exception 'TENANT_GO_LIVE_READINESS_INCOMPLETE' using errcode='55000'; end if;
  insert into public.tenant_onboarding_steps(tenant_id,step_code,status,evidence_summary,updated_by,completed_by,completed_at)
  values
    (p_tenant_id,'output_formats','completed','A tested CSV output profile is published; ASYCUDA XML is optional and not a Go Live prerequisite.',p_actor_user_id,p_actor_user_id,now()),
    (p_tenant_id,'sample_validation','completed','An approved sample shipment has a generated CSV output from the published profile.',p_actor_user_id,p_actor_user_id,now()),
    (p_tenant_id,'customer_acceptance','completed',left('Acceptance by '||v_acceptance.customer_name||' ('||v_acceptance.customer_role||') via '||v_acceptance.acceptance_method||'; evidence: '||v_acceptance.evidence_reference,500),p_actor_user_id,p_actor_user_id,now())
  on conflict(tenant_id,step_code) do update set status='completed',evidence_summary=excluded.evidence_summary,
    updated_by=excluded.updated_by,completed_by=excluded.completed_by,completed_at=excluded.completed_at,updated_at=now();
  update public.tenants set go_live_at=now(),updated_at=now() where id=p_tenant_id returning * into v_tenant;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
  values(p_tenant_id,p_actor_user_id,'platform_support','platform.tenant_marked_live','tenant',p_tenant_id,trim(p_reason),
    jsonb_build_object('go_live_at',v_tenant.go_live_at,'acceptance_recorded',true,'published_csv_required',true,'sample_export_required',true,'asycuda_xml_required',false));
  return jsonb_build_object('tenant_id',v_tenant.id,'status',v_tenant.status,'go_live_at',v_tenant.go_live_at,
    'readiness',public.platform_get_tenant_readiness(p_tenant_id));
end;
$function$;

-- Pending tenants cannot bypass activation evidence through the generic status setter.
create or replace function public.platform_set_tenant_status(
  p_tenant_id uuid,p_actor_user_id uuid,p_new_status text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_tenant public.tenants%rowtype; v_previous_status text;
begin
  if p_tenant_id is null or p_actor_user_id is null then raise exception 'INVALID_PLATFORM_TENANT_STATUS_REQUEST' using errcode='22023'; end if;
  if p_new_status not in ('active','suspended') then raise exception 'INVALID_PLATFORM_TENANT_STATUS' using errcode='22023'; end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_STATUS_REASON_REQUIRED' using errcode='22023'; end if;
  select * into v_tenant from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  v_previous_status:=v_tenant.status;
  if v_previous_status='closed' then raise exception 'CLOSED_TENANT_CANNOT_BE_REACTIVATED' using errcode='55000'; end if;
  if v_previous_status='pending' and p_new_status='active' then raise exception 'TENANT_ACTIVATION_MUST_USE_READINESS_GATE' using errcode='55000'; end if;
  if v_previous_status=p_new_status then raise exception 'TENANT_STATUS_UNCHANGED' using errcode='22023'; end if;
  update public.tenants set status=p_new_status,updated_at=now() where id=p_tenant_id returning * into v_tenant;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
  values(p_tenant_id,p_actor_user_id,'platform_support','platform.tenant_status_changed','tenant',p_tenant_id,trim(p_reason),
    jsonb_build_object('previous_status',v_previous_status,'new_status',p_new_status));
  return jsonb_build_object('tenant_id',v_tenant.id,'status',v_tenant.status,'previous_status',v_previous_status,'updated_at',v_tenant.updated_at);
end;
$function$;

revoke all on function public.platform_get_tenant_readiness(uuid) from public,anon,authenticated;
revoke all on function public.platform_list_tenant_readiness() from public,anon,authenticated;
revoke all on function public.platform_activate_tenant(uuid,uuid,text,text) from public,anon,authenticated;
revoke all on function public.platform_record_tenant_customer_acceptance(uuid,uuid,text,text,text,text) from public,anon,authenticated;
revoke all on function public.platform_mark_tenant_live(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.platform_set_tenant_status(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.platform_get_tenant_readiness(uuid) to service_role;
grant execute on function public.platform_list_tenant_readiness() to service_role;
grant execute on function public.platform_activate_tenant(uuid,uuid,text,text) to service_role;
grant execute on function public.platform_record_tenant_customer_acceptance(uuid,uuid,text,text,text,text) to service_role;
grant execute on function public.platform_mark_tenant_live(uuid,uuid,text) to service_role;
grant execute on function public.platform_set_tenant_status(uuid,uuid,text,text) to service_role;

commit;
