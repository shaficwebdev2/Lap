-- Reclaim expired worker leases after a process crash instead of leaving actions stuck as leased.
create or replace function public.platform_claim_member_account_action_recovery(
  p_tenant_id uuid,p_action_id uuid,p_lease_token uuid,p_stale_after_seconds integer default 120
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_action public.tenant_member_account_actions%rowtype;
begin
  if p_lease_token is null or p_stale_after_seconds is null or p_stale_after_seconds not between 60 and 3600 then
    raise exception 'INVALID_MEMBER_ACCOUNT_RECOVERY_CLAIM' using errcode='22023';
  end if;
  select * into v_action from public.tenant_member_account_actions
    where tenant_id=p_tenant_id and id=p_action_id for update skip locked;
  if not found then return null; end if;
  if v_action.status<>'started' or v_action.recovery_status not in ('pending','leased')
    or v_action.started_at>now()-make_interval(secs=>p_stale_after_seconds)
    or (v_action.recovery_lease_expires_at is not null and v_action.recovery_lease_expires_at>now()) then
    return null;
  end if;
  update public.tenant_member_account_actions set recovery_status='leased',recovery_lease_token=p_lease_token,
    recovery_lease_expires_at=now()+interval '90 seconds',recovery_attempt_count=recovery_attempt_count+1,
    last_recovery_attempt_at=now()
    where id=p_action_id and tenant_id=p_tenant_id returning * into v_action;
  return jsonb_build_object('id',v_action.id,'tenant_id',v_action.tenant_id,'membership_id',v_action.membership_id,
    'actor_user_id',v_action.actor_user_id,'target_user_id',v_action.target_user_id,'action_type',v_action.action_type,
    'status',v_action.status,'auth_step',v_action.auth_step,'recovery_status',v_action.recovery_status,
    'recovery_attempt_count',v_action.recovery_attempt_count,'lease_token',v_action.recovery_lease_token);
end;
$function$;

create or replace function public.platform_list_stale_member_account_actions(p_limit integer default 20)
returns table(tenant_id uuid,action_id uuid)
language plpgsql security definer set search_path=''
as $function$
begin
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'INVALID_MEMBER_ACCOUNT_RECOVERY_LIMIT' using errcode='22023';
  end if;
  return query
    select a.tenant_id,a.id
    from public.tenant_member_account_actions a
    where a.status='started' and a.recovery_status in ('pending','leased')
      and a.started_at<=now()-interval '120 seconds'
      and (a.recovery_lease_expires_at is null or a.recovery_lease_expires_at<=now())
    order by a.started_at,a.id
    limit p_limit;
end;
$function$;
revoke all on function public.platform_claim_member_account_action_recovery(uuid,uuid,uuid,integer) from public,anon,authenticated;
revoke all on function public.platform_list_stale_member_account_actions(integer) from public,anon,authenticated;
grant execute on function public.platform_claim_member_account_action_recovery(uuid,uuid,uuid,integer) to service_role;
grant execute on function public.platform_list_stale_member_account_actions(integer) to service_role;
