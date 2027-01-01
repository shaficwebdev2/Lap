-- Phase 203: new companies must remain pending until the audited onboarding
-- release gate has all six completed checkpoints. The platform control plane
-- can configure pending tenants; tenant operational access remains blocked by
-- the existing active-tenant authorization checks.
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

  -- `pending` is the schema-supported pre-activation state. Never create a
  -- customer directly as active: activation is a separate audited action
  -- guarded by all six evidence-backed onboarding checkpoints in the API.
  insert into public.tenants(name,slug,status) values(trim(p_name),p_slug,'pending') returning * into v_tenant;
  insert into public.tenant_memberships(tenant_id,user_id,status) values(v_tenant.id,p_owner_user_id,'active') returning * into v_membership;
  insert into public.membership_roles(tenant_id,membership_id,role_id) values(v_tenant.id,v_membership.id,v_role_id);
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
    values(v_tenant.id,p_actor_user_id,'platform_support','platform.tenant_created','tenant',v_tenant.id,trim(p_reason),
      jsonb_build_object('tenant_name',v_tenant.name,'slug',v_tenant.slug,'owner_user_id',p_owner_user_id,
        'owner_membership_status','active','owner_role','company_admin','tenant_status','pending'));
  return jsonb_build_object('tenant_id',v_tenant.id,'name',v_tenant.name,'slug',v_tenant.slug,
    'owner_membership_id',v_membership.id,'status',v_tenant.status,'owner_status',v_membership.status);
end;
$function$;
revoke all on function public.platform_create_tenant_with_owner(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.platform_create_tenant_with_owner(uuid,uuid,text,text,text) to service_role;
