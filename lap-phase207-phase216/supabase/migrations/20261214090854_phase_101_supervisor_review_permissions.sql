-- Phase 101: restore the missing operational review permission and make
-- supervisor-only validation-blocker overrides explicit in the tenant role model.
begin;

insert into public.permissions(code, description)
values ('shipments.review', 'Manage operational review exceptions and release clean scanned documents')
on conflict (code) do update set description = excluded.description;

insert into public.roles(code, name, scope)
values ('supervisor', 'Supervisor', 'tenant')
on conflict (code) do update set name = excluded.name, scope = excluded.scope;

-- Supervisors inherit ordinary operations-manager capabilities, plus the
-- separately controlled blocker-override permission. They do not inherit user
-- management or company-administration permissions.
insert into public.role_permissions(role_id, permission_code)
select supervisor.id, manager_permissions.permission_code
from public.roles supervisor
join public.roles manager on manager.code = 'operations_manager' and manager.scope = 'tenant'
join public.role_permissions manager_permissions on manager_permissions.role_id = manager.id
where supervisor.code = 'supervisor' and supervisor.scope = 'tenant'
on conflict do nothing;

insert into public.role_permissions(role_id, permission_code)
select r.id, 'validation.override_blocker'
from public.roles r
where r.scope = 'tenant' and r.code = 'supervisor'
on conflict do nothing;

-- Company administrators manage accounts and configuration; blocker override
-- is a separate operational authority. A company administrator who must act
-- as the supervisor should be assigned a supervisor account by the owner.
delete from public.role_permissions rp
using public.roles r
where rp.role_id = r.id and r.scope = 'tenant' and r.code = 'company_admin'
  and rp.permission_code = 'validation.override_blocker';

-- Exception handling and human release of a clean scanned document are
-- operational review tasks. Read-only auditors do not receive this permission.
insert into public.role_permissions(role_id, permission_code)
select r.id, 'shipments.review'
from public.roles r
where r.scope = 'tenant'
  and r.code in ('company_admin','operations_manager','document_officer','reviewer_approver','supervisor')
on conflict do nothing;

create or replace function public.review_create_tenant_member_v2(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_new_user_id uuid,
  p_role_code text default 'operations_manager'
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_role_id uuid;
  v_membership public.tenant_memberships%rowtype;
begin
  perform 1 from public.tenants where id = p_tenant_id and status = 'active' for update;
  if not found then raise exception 'ACTIVE_TENANT_REQUIRED' using errcode = '55000'; end if;
  if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id, p_tenant_id, 'users.manage') then
    raise exception 'TENANT_MEMBER_MANAGEMENT_PERMISSION_REQUIRED' using errcode = '42501';
  end if;
  if p_new_user_id is null or p_new_user_id = p_actor_user_id then
    raise exception 'INVALID_NEW_MEMBER_ACCOUNT' using errcode = '22023';
  end if;
  if p_role_code is null or p_role_code not in ('operations_manager','supervisor','company_admin') then
    raise exception 'INVALID_TENANT_MEMBER_ROLE' using errcode = '22023';
  end if;
  if not exists (
    select 1 from auth.users
    where id = p_new_user_id and email_confirmed_at is not null and deleted_at is null
  ) then raise exception 'CONFIRMED_AUTH_ACCOUNT_REQUIRED' using errcode = '55000'; end if;
  if exists (select 1 from public.tenant_memberships where user_id = p_new_user_id) then
    raise exception 'USER_ALREADY_LINKED_TO_COMPANY' using errcode = '23505';
  end if;
  select id into v_role_id from public.roles where scope = 'tenant' and code = p_role_code;
  if v_role_id is null then raise exception 'TENANT_ROLE_NOT_FOUND' using errcode = 'P0002'; end if;
  insert into public.tenant_memberships(tenant_id, user_id, status)
  values (p_tenant_id, p_new_user_id, 'active') returning * into v_membership;
  insert into public.membership_roles(tenant_id, membership_id, role_id)
  values (p_tenant_id, v_membership.id, v_role_id);
  insert into public.audit_events(tenant_id, actor_user_id, actor_kind, action, object_type, object_id, metadata)
  values (
    p_tenant_id, p_actor_user_id, 'user', 'tenant.member_created', 'tenant_membership', v_membership.id,
    jsonb_build_object('target_user_id', p_new_user_id, 'role_code', p_role_code, 'membership_status', 'active')
  );
  return jsonb_build_object(
    'membership_id', v_membership.id, 'tenant_id', p_tenant_id, 'user_id', p_new_user_id,
    'status', v_membership.status, 'role_code', p_role_code, 'created_at', v_membership.created_at
  );
end;
$function$;

revoke all on function public.review_create_tenant_member_v2(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.review_create_tenant_member_v2(uuid, uuid, uuid, text) to service_role;

commit;
