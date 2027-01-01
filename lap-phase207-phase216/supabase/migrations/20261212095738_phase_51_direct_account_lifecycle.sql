-- Phase 51: direct company account creation, reversible deactivation/reactivation,
-- administrator-controlled password resets, and removal of invitation workflows.
-- Passwords are handled only by Supabase Auth Admin APIs. No password, hash,
-- reset token, or credential is stored in application tables or audit metadata.

create table if not exists public.tenant_member_account_actions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  membership_id uuid not null,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  target_user_id uuid not null references auth.users(id) on delete restrict,
  action_type text not null check (action_type in ('deactivate','reactivate','password_reset')),
  status text not null default 'started' check (status in ('started','completed','failed')),
  reason text not null check (length(trim(reason)) between 10 and 500),
  sessions_revoked integer not null default 0 check (sessions_revoked >= 0),
  outcome_code text check (outcome_code is null or outcome_code ~ '^[A-Z0-9_:-]{1,100}$'),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint tenant_member_account_action_membership_fk
    foreign key (tenant_id,membership_id)
    references public.tenant_memberships(tenant_id,id) on delete restrict,
  constraint tenant_member_account_action_status_check check (
    (status='started' and completed_at is null)
    or (status in ('completed','failed') and completed_at is not null)
  )
);
create index if not exists tenant_member_account_actions_history_idx
  on public.tenant_member_account_actions(tenant_id,membership_id,started_at desc);
alter table public.tenant_member_account_actions enable row level security;
revoke all on public.tenant_member_account_actions from anon,authenticated;
grant all on public.tenant_member_account_actions to service_role;

-- Invitation status is no longer a valid lifecycle state. Refuse to migrate if
-- any pending invitation remains; do not silently discard an employee record.
do $block$
begin
  if exists(select 1 from public.tenant_memberships where status='invited') then
    raise exception 'PENDING_INVITATIONS_MUST_BE_RESOLVED_BEFORE_PHASE_51' using errcode='55000';
  end if;
  alter table public.tenant_memberships drop constraint if exists tenant_memberships_status_check;
  alter table public.tenant_memberships add constraint tenant_memberships_status_check
    check (status in ('active','suspended','revoked'));
end;
$block$;

create or replace function public.review_create_tenant_member(
  p_tenant_id uuid,p_actor_user_id uuid,p_new_user_id uuid,p_make_company_admin boolean default false
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_role_id uuid;v_membership public.tenant_memberships%rowtype;v_role_code text;
begin
  perform 1 from public.tenants where id=p_tenant_id and status='active' for update;
  if not found then raise exception 'ACTIVE_TENANT_REQUIRED' using errcode='55000'; end if;
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'users.manage') then
    raise exception 'TENANT_MEMBER_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_new_user_id is null or p_new_user_id=p_actor_user_id then raise exception 'INVALID_NEW_MEMBER_ACCOUNT' using errcode='22023'; end if;
  if not exists(select 1 from auth.users where id=p_new_user_id and email_confirmed_at is not null and deleted_at is null) then
    raise exception 'CONFIRMED_AUTH_ACCOUNT_REQUIRED' using errcode='55000';
  end if;
  if exists(select 1 from public.tenant_memberships where user_id=p_new_user_id) then
    raise exception 'USER_ALREADY_LINKED_TO_COMPANY' using errcode='23505';
  end if;
  v_role_code:=case when coalesce(p_make_company_admin,false) then 'company_admin' else 'operations_manager' end;
  select id into v_role_id from public.roles where scope='tenant' and code=v_role_code;
  if v_role_id is null then raise exception 'TENANT_ROLE_NOT_FOUND' using errcode='P0002'; end if;
  insert into public.tenant_memberships(tenant_id,user_id,status)
    values(p_tenant_id,p_new_user_id,'active') returning * into v_membership;
  insert into public.membership_roles(tenant_id,membership_id,role_id)
    values(p_tenant_id,v_membership.id,v_role_id);
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
    values(p_tenant_id,p_actor_user_id,'user','tenant.member_created','tenant_membership',v_membership.id,
      jsonb_build_object('target_user_id',p_new_user_id,'role_code',v_role_code,'membership_status','active'));
  return jsonb_build_object('membership_id',v_membership.id,'tenant_id',p_tenant_id,'user_id',p_new_user_id,
    'status',v_membership.status,'role_code',v_role_code,'created_at',v_membership.created_at);
end;
$function$;

create or replace function public.platform_create_tenant_with_owner(
  p_actor_user_id uuid,p_owner_user_id uuid,p_name text,p_slug text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_tenant public.tenants%rowtype;v_membership public.tenant_memberships%rowtype;v_role_id uuid;
begin
  if p_actor_user_id is null or p_owner_user_id is null or p_actor_user_id=p_owner_user_id then
    raise exception 'PLATFORM_ACTOR_AND_NEW_OWNER_REQUIRED' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
  if not exists(select 1 from auth.users where id=p_owner_user_id and email_confirmed_at is not null and deleted_at is null) then
    raise exception 'CONFIRMED_OWNER_ACCOUNT_REQUIRED' using errcode='55000';
  end if;
  if exists(select 1 from public.tenant_memberships where user_id=p_owner_user_id) then
    raise exception 'OWNER_ALREADY_LINKED_TO_COMPANY' using errcode='23505';
  end if;
  if p_name is null or length(trim(p_name)) not between 1 and 200
    or p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' then
    raise exception 'INVALID_TENANT_DETAILS' using errcode='22023';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then
    raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023';
  end if;
  if exists(select 1 from public.tenants where slug=p_slug) then raise exception 'TENANT_SLUG_ALREADY_EXISTS' using errcode='23505'; end if;
  select id into v_role_id from public.roles where code='company_admin' and scope='tenant';
  if v_role_id is null then raise exception 'COMPANY_ADMIN_ROLE_MISSING' using errcode='55000'; end if;
  insert into public.tenants(name,slug,status) values(trim(p_name),p_slug,'active') returning * into v_tenant;
  insert into public.tenant_memberships(tenant_id,user_id,status) values(v_tenant.id,p_owner_user_id,'active') returning * into v_membership;
  insert into public.membership_roles(tenant_id,membership_id,role_id) values(v_tenant.id,v_membership.id,v_role_id);
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
    values(v_tenant.id,p_actor_user_id,'platform_support','platform.tenant_created','tenant',v_tenant.id,trim(p_reason),
      jsonb_build_object('tenant_name',v_tenant.name,'slug',v_tenant.slug,'owner_user_id',p_owner_user_id,
        'owner_membership_status','active','owner_role','company_admin'));
  return jsonb_build_object('tenant_id',v_tenant.id,'name',v_tenant.name,'slug',v_tenant.slug,
    'owner_membership_id',v_membership.id,'status',v_tenant.status,'owner_status',v_membership.status);
end;
$function$;

create or replace function public.review_begin_member_account_action(
  p_tenant_id uuid,p_membership_id uuid,p_actor_user_id uuid,p_action_type text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_member public.tenant_memberships%rowtype;v_is_company_admin boolean;v_active_admins integer;
  v_action public.tenant_member_account_actions%rowtype;v_sessions_revoked integer:=0;
begin
  perform 1 from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'users.manage') then
    raise exception 'TENANT_MEMBER_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_action_type is null or p_action_type not in ('deactivate','reactivate','password_reset') then
    raise exception 'INVALID_MEMBER_ACCOUNT_ACTION' using errcode='22023';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then
    raise exception 'MEMBER_ACCOUNT_ACTION_REASON_REQUIRED' using errcode='22023';
  end if;
  select * into v_member from public.tenant_memberships where tenant_id=p_tenant_id and id=p_membership_id for update;
  if not found then raise exception 'TENANT_MEMBERSHIP_NOT_FOUND' using errcode='P0002'; end if;
  if p_action_type in ('deactivate','reactivate') and v_member.user_id=p_actor_user_id then
    raise exception 'CANNOT_CHANGE_OWN_MEMBERSHIP_STATUS' using errcode='42501';
  end if;
  select exists(select 1 from public.membership_roles mr join public.roles r on r.id=mr.role_id
    where mr.tenant_id=p_tenant_id and mr.membership_id=p_membership_id and r.scope='tenant' and r.code='company_admin')
    into v_is_company_admin;
  if p_action_type='deactivate' then
    if v_member.status<>'active' then raise exception 'MEMBER_NOT_ACTIVE' using errcode='55000'; end if;
    if v_is_company_admin then
      select count(*) into v_active_admins from public.tenant_memberships tm
        join public.membership_roles mr on mr.tenant_id=tm.tenant_id and mr.membership_id=tm.id
        join public.roles r on r.id=mr.role_id
        where tm.tenant_id=p_tenant_id and tm.status='active' and r.scope='tenant' and r.code='company_admin';
      if v_active_admins<=1 then raise exception 'LAST_ACTIVE_COMPANY_ADMIN_REQUIRED' using errcode='55000'; end if;
    end if;
    update public.tenant_memberships set status='revoked' where tenant_id=p_tenant_id and id=p_membership_id;
  elsif p_action_type='reactivate' then
    if v_member.status not in ('revoked','suspended') then raise exception 'MEMBER_NOT_DEACTIVATED' using errcode='55000'; end if;
  else
    if v_member.status<>'active' then raise exception 'MEMBER_NOT_ACTIVE' using errcode='55000'; end if;
  end if;
  delete from auth.sessions where user_id=v_member.user_id;
  get diagnostics v_sessions_revoked=row_count;
  insert into public.tenant_member_account_actions(tenant_id,membership_id,actor_user_id,target_user_id,action_type,reason,sessions_revoked)
    values(p_tenant_id,p_membership_id,p_actor_user_id,v_member.user_id,p_action_type,trim(p_reason),v_sessions_revoked)
    returning * into v_action;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
    values(p_tenant_id,p_actor_user_id,'user','tenant.member_'||p_action_type||'_started','tenant_membership',p_membership_id,trim(p_reason),
      jsonb_build_object('account_action_id',v_action.id,'target_user_id',v_member.user_id,
        'previous_status',v_member.status,'current_status',case when p_action_type='deactivate' then 'revoked' else v_member.status end,
        'sessions_revoked',v_sessions_revoked));
  return jsonb_build_object('action_id',v_action.id,'action_type',v_action.action_type,'status',v_action.status,
    'membership_id',p_membership_id,'target_user_id',v_member.user_id,'sessions_revoked',v_sessions_revoked);
end;
$function$;

create or replace function public.review_finish_member_account_action(
  p_tenant_id uuid,p_action_id uuid,p_actor_user_id uuid,p_succeeded boolean,p_failure_code text default null
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_action public.tenant_member_account_actions%rowtype;v_member public.tenant_memberships%rowtype;v_new_status text;
begin
  select * into v_action from public.tenant_member_account_actions
    where tenant_id=p_tenant_id and id=p_action_id for update;
  if not found then raise exception 'MEMBER_ACCOUNT_ACTION_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or p_actor_user_id<>v_action.actor_user_id
    or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'users.manage') then
    raise exception 'TENANT_MEMBER_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if v_action.status<>'started' then raise exception 'MEMBER_ACCOUNT_ACTION_ALREADY_FINISHED' using errcode='55000'; end if;
  if p_succeeded is null then raise exception 'MEMBER_ACCOUNT_ACTION_OUTCOME_REQUIRED' using errcode='22023'; end if;
  if not coalesce(p_succeeded,false) and (p_failure_code is null or p_failure_code !~ '^[A-Z0-9_:-]{1,100}$') then
    raise exception 'MEMBER_ACCOUNT_ACTION_FAILURE_CODE_REQUIRED' using errcode='22023';
  end if;
  if p_succeeded and p_failure_code is not null then raise exception 'UNEXPECTED_MEMBER_ACCOUNT_FAILURE_CODE' using errcode='22023'; end if;
  select * into v_member from public.tenant_memberships where tenant_id=p_tenant_id and id=v_action.membership_id for update;
  if not found or v_member.user_id<>v_action.target_user_id then raise exception 'TENANT_MEMBERSHIP_NOT_FOUND' using errcode='P0002'; end if;
  if p_succeeded and v_action.action_type='reactivate' then
    if v_member.status not in ('revoked','suspended') then raise exception 'MEMBER_NOT_DEACTIVATED' using errcode='55000'; end if;
    update public.tenant_memberships set status='active' where tenant_id=p_tenant_id and id=v_action.membership_id;
    v_new_status:='active';
  elsif v_action.action_type='deactivate' then
    v_new_status:='revoked';
  else
    v_new_status:=v_member.status;
  end if;
  update public.tenant_member_account_actions set status=case when p_succeeded then 'completed' else 'failed' end,
    outcome_code=case when p_succeeded then null else p_failure_code end,completed_at=now()
    where id=v_action.id and tenant_id=p_tenant_id returning * into v_action;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
    values(p_tenant_id,p_actor_user_id,'user','tenant.member_'||v_action.action_type||case when p_succeeded then '_completed' else '_failed' end,
      'tenant_membership',v_action.membership_id,v_action.reason,
      jsonb_build_object('account_action_id',v_action.id,'target_user_id',v_action.target_user_id,
        'outcome',v_action.status,'failure_code',v_action.outcome_code,'membership_status',v_new_status));
  return jsonb_build_object('action_id',v_action.id,'action_type',v_action.action_type,'status',v_action.status,
    'membership_status',v_new_status,'completed_at',v_action.completed_at);
end;
$function$;

-- The direct-account workflow supersedes all invite/accept RPCs. Remove them so
-- stale application code cannot create invitation-only memberships.
drop function if exists public.review_invite_tenant_member(uuid,uuid,uuid,text);
drop function if exists public.review_accept_pending_tenant_memberships(uuid);
drop function if exists public.platform_create_tenant(uuid,uuid,text,text);

revoke all on function public.review_create_tenant_member(uuid,uuid,uuid,boolean) from public,anon,authenticated;
revoke all on function public.platform_create_tenant_with_owner(uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.review_begin_member_account_action(uuid,uuid,uuid,text,text) from public,anon,authenticated;
revoke all on function public.review_finish_member_account_action(uuid,uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.review_create_tenant_member(uuid,uuid,uuid,boolean) to service_role;
grant execute on function public.platform_create_tenant_with_owner(uuid,uuid,text,text,text) to service_role;
grant execute on function public.review_begin_member_account_action(uuid,uuid,uuid,text,text) to service_role;
grant execute on function public.review_finish_member_account_action(uuid,uuid,uuid,boolean,text) to service_role;
