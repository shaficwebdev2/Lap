-- Phase 42: audited platform-level tenant activation and suspension.
-- The HTTP control plane checks PLATFORM_ADMIN_USER_IDS before calling this
-- service-role-only RPC. This function performs the state change and audit atomically.
create or replace function public.platform_set_tenant_status(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_new_status text,
  p_reason text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tenant public.tenants%rowtype;
  v_previous_status text;
begin
  if p_tenant_id is null or p_actor_user_id is null then
    raise exception 'INVALID_PLATFORM_TENANT_STATUS_REQUEST' using errcode='22023';
  end if;
  if p_new_status not in ('active','suspended') then
    raise exception 'INVALID_PLATFORM_TENANT_STATUS' using errcode='22023';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 500 then
    raise exception 'PLATFORM_STATUS_REASON_REQUIRED' using errcode='22023';
  end if;

  select * into v_tenant from public.tenants where id=p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002'; end if;
  v_previous_status := v_tenant.status;
  if v_previous_status = 'closed' then
    raise exception 'CLOSED_TENANT_CANNOT_BE_REACTIVATED' using errcode='55000';
  end if;
  if v_previous_status = p_new_status then
    raise exception 'TENANT_STATUS_UNCHANGED' using errcode='22023';
  end if;

  update public.tenants set status=p_new_status,updated_at=now() where id=p_tenant_id returning * into v_tenant;
  insert into public.audit_events(
    tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata
  ) values (
    p_tenant_id,p_actor_user_id,'platform_support','platform.tenant_status_changed',
    'tenant',p_tenant_id,trim(p_reason),
    jsonb_build_object('previous_status',v_previous_status,'new_status',p_new_status)
  );

  return jsonb_build_object('tenant_id',v_tenant.id,'status',v_tenant.status,'previous_status',v_previous_status,'updated_at',v_tenant.updated_at);
end;
$function$;
revoke all on function public.platform_set_tenant_status(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.platform_set_tenant_status(uuid,uuid,text,text) to service_role;
