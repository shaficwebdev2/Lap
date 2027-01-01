-- Phase 53 follow-up: service-only discovery RPC for the background recovery worker.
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
    where a.status='started' and a.recovery_status='pending'
      and a.started_at<=now()-interval '120 seconds'
      and (a.recovery_lease_expires_at is null or a.recovery_lease_expires_at<=now())
    order by a.started_at,a.id
    limit p_limit;
end;
$function$;
revoke all on function public.platform_list_stale_member_account_actions(integer) from public,anon,authenticated;
grant execute on function public.platform_list_stale_member_account_actions(integer) to service_role;
