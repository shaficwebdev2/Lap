begin;
create or replace function app_private.is_active_tenant_member(target_tenant uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists (
   select 1 from public.tenant_memberships m
   join public.tenants t on t.id=m.tenant_id
   where m.tenant_id=target_tenant
     and m.user_id=(select auth.uid())
     and m.status='active' and t.status='active'
 );
$$;
revoke all on function app_private.is_active_tenant_member(uuid) from public, anon;
grant execute on function app_private.is_active_tenant_member(uuid) to authenticated;
create or replace function app_private.has_tenant_permission(
 actor_user uuid, target_tenant uuid, requested_permission text
)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists (
   select 1 from public.tenant_memberships m
   join public.tenants t on t.id=m.tenant_id
   join public.membership_roles mr on mr.tenant_id=m.tenant_id and mr.membership_id=m.id
   join public.roles r on r.id=mr.role_id and r.scope='tenant'
   join public.role_permissions rp on rp.role_id=r.id
   where m.user_id=actor_user and m.tenant_id=target_tenant
     and m.status='active' and t.status='active'
     and rp.permission_code=requested_permission
 );
$$;
revoke all on function app_private.has_tenant_permission(uuid,uuid,text)
 from public, anon, authenticated;
grant execute on function app_private.has_tenant_permission(uuid,uuid,text) to service_role;
commit;
