create table if not exists public.platform_memberships(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 role_id uuid not null references public.roles(id) on delete restrict,
 status text not null default 'active' check(status in ('active','suspended','revoked')),
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 unique(user_id,role_id)
);
alter table public.platform_memberships enable row level security;
revoke all on public.platform_memberships from anon,authenticated;
grant select,insert,update,delete on public.platform_memberships to service_role;

insert into public.permissions(code,description) values
('platform.tenant_support','Create and support tenant workspaces'),
('platform.audit.read','Read platform-level audit information') on conflict(code) do nothing;
insert into public.role_permissions(role_id,permission_code)
select id,'platform.tenant_support' from public.roles where scope='platform' and code='platform_support' on conflict do nothing;
insert into public.role_permissions(role_id,permission_code)
select id,'platform.audit.read' from public.roles where scope='platform' and code='platform_support' on conflict do nothing;

create or replace function app_private.has_platform_permission(p_user_id uuid,p_permission_code text)
returns boolean language sql stable security definer set search_path='' as $function$
 select exists(
  select 1 from public.platform_memberships pm
  join public.roles r on r.id=pm.role_id and r.scope='platform'
  join public.role_permissions rp on rp.role_id=r.id
  where pm.user_id=p_user_id and pm.status='active' and rp.permission_code=p_permission_code
 );
$function$;
revoke all on function app_private.has_platform_permission(uuid,text) from public,anon,authenticated;

create or replace function public.user_has_platform_permission(p_user_id uuid,p_permission_code text)
returns boolean language plpgsql stable security definer set search_path='' as $function$
begin
 if auth.uid() is null or auth.uid()<>p_user_id then return false; end if;
 return app_private.has_platform_permission(p_user_id,p_permission_code);
end;
$function$;
revoke all on function public.user_has_platform_permission(uuid,text) from public,anon;
grant execute on function public.user_has_platform_permission(uuid,text) to authenticated;

create or replace function public.platform_bootstrap_first_admin(p_user_id uuid)
returns uuid language plpgsql security definer set search_path='' as $function$
declare v_role_id uuid;v_id uuid;
begin
 if p_user_id is null then raise exception 'PLATFORM_BOOTSTRAP_USER_REQUIRED' using errcode='22023'; end if;
 if not exists(select 1 from auth.users where id=p_user_id and email_confirmed_at is not null) then raise exception 'PLATFORM_BOOTSTRAP_USER_MUST_HAVE_CONFIRMED_EMAIL' using errcode='42501'; end if;
 if exists(select 1 from public.platform_memberships where status='active') then raise exception 'PLATFORM_ALREADY_BOOTSTRAPPED' using errcode='55000'; end if;
 select id into v_role_id from public.roles where scope='platform' and code='platform_support';
 if v_role_id is null then raise exception 'PLATFORM_SUPPORT_ROLE_MISSING' using errcode='55000'; end if;
 insert into public.platform_memberships(user_id,role_id,status) values(p_user_id,v_role_id,'active')
 on conflict(user_id,role_id) do update set status='active' returning id into v_id;
 return v_id;
end;
$function$;
revoke all on function public.platform_bootstrap_first_admin(uuid) from public,anon,authenticated;
grant execute on function public.platform_bootstrap_first_admin(uuid) to service_role;

create or replace function public.platform_create_tenant(p_actor_user_id uuid,p_owner_user_id uuid,p_name text,p_slug text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_tenant public.tenants%rowtype;v_membership_id uuid;v_role_id uuid;
begin
 if p_actor_user_id is null or p_owner_user_id is null or not app_private.has_platform_permission(p_actor_user_id,'platform.tenant_support') then raise exception 'PLATFORM_TENANT_SUPPORT_PERMISSION_REQUIRED' using errcode='42501'; end if;
 if p_name is null or length(trim(p_name)) not between 1 and 200 or p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' then raise exception 'INVALID_TENANT_DETAILS' using errcode='22023'; end if;
 if exists(select 1 from public.tenants where slug=p_slug) then raise exception 'TENANT_SLUG_ALREADY_EXISTS' using errcode='23505'; end if;
 select id into v_role_id from public.roles where code='company_admin' and scope='tenant';
 if v_role_id is null then raise exception 'COMPANY_ADMIN_ROLE_MISSING' using errcode='55000'; end if;
 insert into public.tenants(name,slug,status) values(trim(p_name),p_slug,'active') returning * into v_tenant;
 insert into public.tenant_memberships(tenant_id,user_id,status) values(v_tenant.id,p_owner_user_id,'invited') returning id into v_membership_id;
 insert into public.membership_roles(tenant_id,membership_id,role_id) values(v_tenant.id,v_membership_id,v_role_id);
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(v_tenant.id,p_actor_user_id,'platform_support','platform.tenant_created','tenant',v_tenant.id,
 jsonb_build_object('tenant_name',v_tenant.name,'slug',v_tenant.slug,'owner_user_id',p_owner_user_id));
 return jsonb_build_object('tenant_id',v_tenant.id,'name',v_tenant.name,'slug',v_tenant.slug,'owner_membership_id',v_membership_id,'status',v_tenant.status);
end;
$function$;
revoke all on function public.platform_create_tenant(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.platform_create_tenant(uuid,uuid,text,text) to service_role;
