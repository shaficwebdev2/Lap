-- Phase 36: two-person review and atomic publication for output-format changes.
-- A draft is immutable. Approval clones that exact draft into a new published
-- version and switches only the matching tenant/target/message/profile scope.

create table if not exists public.tenant_output_profile_change_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  target_system text not null check (target_system ~ '^[a-z][a-z0-9_-]{1,39}$'),
  message_type text not null check (message_type in ('custom','awmds','awbolds','sad')),
  profile_key text not null check (profile_key ~ '^[a-z][a-z0-9_-]{1,59}$'),
  base_profile_id uuid,
  draft_profile_id uuid not null,
  reason text not null check (length(trim(reason)) between 10 and 500),
  status text not null default 'submitted' check (status in ('submitted','published','rejected')),
  requested_by uuid not null references auth.users(id) on delete restrict,
  requested_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  review_reason text check (review_reason is null or length(review_reason) <= 500),
  published_profile_id uuid,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint output_change_base_profile_fk foreign key (tenant_id,base_profile_id)
    references public.tenant_output_profiles(tenant_id,id) on delete restrict,
  constraint output_change_draft_profile_fk foreign key (tenant_id,draft_profile_id)
    references public.tenant_output_profiles(tenant_id,id) on delete restrict,
  constraint output_change_published_profile_fk foreign key (tenant_id,published_profile_id)
    references public.tenant_output_profiles(tenant_id,id) on delete restrict,
  constraint output_change_review_metadata_check check (
    (status='submitted' and reviewed_by is null and reviewed_at is null and published_at is null and published_profile_id is null)
    or (status='published' and reviewed_by is not null and reviewed_at is not null and published_at is not null and published_profile_id is not null)
    or (status='rejected' and reviewed_by is not null and reviewed_at is not null and published_at is null and published_profile_id is null)
  )
);

create unique index if not exists tenant_output_profile_one_open_change_request_idx
  on public.tenant_output_profile_change_requests(tenant_id,target_system,message_type,profile_key)
  where status='submitted';
create index if not exists tenant_output_profile_change_requests_history_idx
  on public.tenant_output_profile_change_requests(tenant_id,created_at desc);

alter table public.tenant_output_profile_change_requests enable row level security;
create policy tenant_output_profile_change_requests_manager_read
  on public.tenant_output_profile_change_requests for select to authenticated
  using (app_private.has_tenant_permission(auth.uid(),tenant_id,'outputs.manage_profile')
      or app_private.has_tenant_permission(auth.uid(),tenant_id,'outputs.approve_profile_change'));
revoke all on public.tenant_output_profile_change_requests from anon,authenticated;
grant select on public.tenant_output_profile_change_requests to authenticated;

insert into public.permissions(code,description)
values ('outputs.approve_profile_change','Review and approve another user''s output-format change request')
on conflict(code) do nothing;
insert into public.role_permissions(role_id,permission_code)
select id,'outputs.approve_profile_change' from public.roles
where scope='tenant' and code='company_admin'
on conflict do nothing;

create or replace function public.review_submit_output_profile_change_request(
 p_tenant_id uuid,p_actor_user_id uuid,p_draft_profile_id uuid,p_base_profile_id uuid,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_draft public.tenant_output_profiles%rowtype;v_active_id uuid;v_request public.tenant_output_profile_change_requests%rowtype;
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
  if jsonb_array_length(v_draft.csv_columns)=0 and coalesce(v_draft.xml_mapping->'root'->>'name','')='' then
    raise exception 'OUTPUT_PROFILE_HAS_NO_PUBLISHED_OUTPUT' using errcode='22023';
  end if;
  if coalesce(v_draft.xml_mapping->'root'->>'name','')<>'' and (v_draft.target_system<>'asycuda_world' or v_draft.message_type not in ('awmds','awbolds','sad') or jsonb_array_length(v_draft.csv_columns)<>0) then raise exception 'INVALID_XML_OUTPUT_PROFILE' using errcode='22023'; end if;
  if coalesce(v_draft.xml_mapping->'root'->>'name','')='' and (v_draft.message_type<>'custom' or v_draft.csv_columns is null or jsonb_array_length(v_draft.csv_columns)=0 or v_draft.xsd_storage_object_key is not null or v_draft.xsd_bundle_manifest_object_key is not null) then raise exception 'INVALID_CSV_OUTPUT_PROFILE' using errcode='22023'; end if;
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
  insert into public.tenant_output_profile_change_requests(tenant_id,target_system,message_type,profile_key,base_profile_id,draft_profile_id,reason,requested_by)
  values(p_tenant_id,v_draft.target_system,v_draft.message_type,v_draft.profile_key,p_base_profile_id,v_draft.id,trim(p_reason),p_actor_user_id)
  returning * into v_request;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
  values(p_tenant_id,p_actor_user_id,'user','output.profile_change_submitted','output_profile_change_request',v_request.id,
    jsonb_build_object('draft_profile_id',v_draft.id,'base_profile_id',p_base_profile_id,'target_system',v_draft.target_system,'message_type',v_draft.message_type,'profile_key',v_draft.profile_key));
  return jsonb_build_object('id',v_request.id,'tenant_id',v_request.tenant_id,'target_system',v_request.target_system,
    'message_type',v_request.message_type,'profile_key',v_request.profile_key,'base_profile_id',v_request.base_profile_id,
    'draft_profile_id',v_request.draft_profile_id,'reason',v_request.reason,'status',v_request.status,'requested_at',v_request.requested_at);
end;
$function$;

create or replace function public.review_decide_output_profile_change_request(
 p_tenant_id uuid,p_actor_user_id uuid,p_request_id uuid,p_decision text,p_review_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_request public.tenant_output_profile_change_requests%rowtype;v_draft public.tenant_output_profiles%rowtype;
v_active_id uuid;v_new public.tenant_output_profiles%rowtype;v_version integer;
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
  select coalesce(max(version),0)+1 into v_version from public.tenant_output_profiles where tenant_id=p_tenant_id;
  update public.tenant_output_profiles set is_active=false where tenant_id=p_tenant_id and target_system=v_request.target_system
    and message_type=v_request.message_type and profile_key=v_request.profile_key and is_active=true;
  insert into public.tenant_output_profiles(tenant_id,name,version,target_system,message_type,profile_key,csv_columns,xml_mapping,
    xsd_storage_object_key,xsd_bundle_manifest_object_key,is_active,is_published,created_by,updated_by)
  values(p_tenant_id,v_draft.name,v_version,v_draft.target_system,v_draft.message_type,v_draft.profile_key,v_draft.csv_columns,
    v_draft.xml_mapping,v_draft.xsd_storage_object_key,v_draft.xsd_bundle_manifest_object_key,true,true,p_actor_user_id,p_actor_user_id)
  returning * into v_new;
  update public.tenant_output_profile_change_requests set status='published',reviewed_by=p_actor_user_id,reviewed_at=now(),
    review_reason=trim(p_review_reason),published_profile_id=v_new.id,published_at=now(),updated_at=now()
  where id=v_request.id and tenant_id=p_tenant_id returning * into v_request;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
  values(p_tenant_id,p_actor_user_id,'user','output.profile_change_published','output_profile_change_request',v_request.id,
    jsonb_build_object('draft_profile_id',v_draft.id,'published_profile_id',v_new.id,'published_version',v_new.version,
      'previous_profile_id',v_request.base_profile_id,'target_system',v_new.target_system,'message_type',v_new.message_type,'profile_key',v_new.profile_key));
  return jsonb_build_object('id',v_request.id,'status',v_request.status,'published_profile_id',v_new.id,
    'published_version',v_new.version,'reviewed_at',v_request.reviewed_at);
end;
$function$;

revoke all on function public.review_submit_output_profile_change_request(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.review_decide_output_profile_change_request(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.review_submit_output_profile_change_request(uuid,uuid,uuid,uuid,text) to service_role;
grant execute on function public.review_decide_output_profile_change_request(uuid,uuid,uuid,text,text) to service_role;

-- Permit an existing company administrator to invite a second company administrator.
-- This is required for independent profile-change approval when the first owner is
-- the only administrator. Assignment still requires users.manage at the API and RPC.
create or replace function public.review_invite_tenant_member(
 p_tenant_id uuid,p_actor_user_id uuid,p_invited_user_id uuid,p_role_code text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_membership public.tenant_memberships%rowtype;v_role_id uuid;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'users.manage') then
   raise exception 'TENANT_MEMBER_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501';
 end if;
 if p_invited_user_id is null or p_role_code not in ('company_admin','document_officer','reviewer_approver','operations_manager','read_only_auditor') then
   raise exception 'INVALID_TENANT_MEMBER_ROLE' using errcode='22023';
 end if;
 select id into v_role_id from public.roles where code=p_role_code and scope='tenant';
 if v_role_id is null then raise exception 'TENANT_ROLE_NOT_FOUND' using errcode='P0002'; end if;
 insert into public.tenant_memberships(tenant_id,user_id,status) values(p_tenant_id,p_invited_user_id,'invited')
 on conflict(tenant_id,user_id) do update set status=case when public.tenant_memberships.status='revoked' then 'invited' else public.tenant_memberships.status end
 returning * into v_membership;
 if v_membership.status<>'invited' then raise exception 'TENANT_MEMBER_NOT_INVITABLE' using errcode='23505'; end if;
 delete from public.membership_roles where tenant_id=p_tenant_id and membership_id=v_membership.id;
 insert into public.membership_roles(tenant_id,membership_id,role_id) values(p_tenant_id,v_membership.id,v_role_id) on conflict do nothing;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','tenant.member_invited','tenant_membership',v_membership.id,
   jsonb_build_object('invited_user_id',p_invited_user_id,'role_code',p_role_code));
 return jsonb_build_object('membership_id',v_membership.id,'tenant_id',p_tenant_id,'user_id',p_invited_user_id,
   'status',v_membership.status,'role_code',p_role_code);
end;
$function$;
revoke all on function public.review_invite_tenant_member(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.review_invite_tenant_member(uuid,uuid,uuid,text) to service_role;
