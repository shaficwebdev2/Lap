-- Phase 53: durable progress markers and guarded recovery for cross-system Auth operations.
-- No passwords, hashes, tokens, or credential material are stored here.

alter table public.tenant_member_account_actions
  add column if not exists auth_step text not null default 'legacy_unknown'
    check (auth_step in ('legacy_unknown','not_started','ban_confirmed','password_updated','unban_confirmed')),
  add column if not exists recovery_status text not null default 'manual_review_required'
    check (recovery_status in ('pending','leased','recovered','manual_review_required')),
  add column if not exists recovery_attempt_count integer not null default 0
    check (recovery_attempt_count >= 0),
  add column if not exists last_recovery_attempt_at timestamptz,
  add column if not exists last_recovery_error_code text
    check (last_recovery_error_code is null or last_recovery_error_code ~ '^[A-Z0-9_:-]{1,100}$'),
  add column if not exists recovery_lease_token uuid,
  add column if not exists recovery_lease_expires_at timestamptz,
  add column if not exists auth_step_updated_at timestamptz;

create index if not exists tenant_member_account_actions_recovery_idx
  on public.tenant_member_account_actions(tenant_id, started_at)
  where status = 'started' and recovery_status in ('pending','leased');

create or replace function public.app_private_initialize_member_account_recovery()
returns trigger language plpgsql set search_path=''
as $function$
begin
  new.auth_step := 'not_started';
  new.recovery_status := 'pending';
  new.recovery_lease_token := null;
  -- Allow the initiating HTTP request a bounded window to complete the Auth API sequence.
  new.recovery_lease_expires_at := now() + interval '10 minutes';
  new.auth_step_updated_at := now();
  return new;
end;
$function$;

drop trigger if exists tenant_member_account_action_recovery_init on public.tenant_member_account_actions;
create trigger tenant_member_account_action_recovery_init
before insert on public.tenant_member_account_actions
for each row execute function public.app_private_initialize_member_account_recovery();


create or replace function public.app_private_sync_member_account_recovery_status()
returns trigger language plpgsql set search_path=''
as $function$
begin
  if new.status='completed' then
    new.recovery_status := 'recovered';
    new.recovery_lease_token := null;
    new.recovery_lease_expires_at := null;
    new.last_recovery_error_code := null;
  elsif new.status='failed' then
    new.recovery_status := 'manual_review_required';
    new.recovery_lease_token := null;
    new.recovery_lease_expires_at := null;
  end if;
  return new;
end;
$function$;

drop trigger if exists tenant_member_account_action_recovery_status_sync on public.tenant_member_account_actions;
create trigger tenant_member_account_action_recovery_status_sync
before update of status on public.tenant_member_account_actions
for each row execute function public.app_private_sync_member_account_recovery_status();

create or replace function public.platform_record_member_account_action_step(
  p_tenant_id uuid,p_action_id uuid,p_actor_user_id uuid,p_next_step text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_action public.tenant_member_account_actions%rowtype; v_allowed boolean := false;
begin
  select * into v_action from public.tenant_member_account_actions
    where tenant_id=p_tenant_id and id=p_action_id for update;
  if not found then raise exception 'MEMBER_ACCOUNT_ACTION_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or p_actor_user_id<>v_action.actor_user_id then
    raise exception 'MEMBER_ACCOUNT_ACTION_ACTOR_MISMATCH' using errcode='42501';
  end if;
  if v_action.status<>'started' or v_action.recovery_status not in ('pending','leased') then
    raise exception 'MEMBER_ACCOUNT_ACTION_NOT_RECOVERABLE' using errcode='55000';
  end if;
  v_allowed := case v_action.action_type
    when 'deactivate' then v_action.auth_step in ('not_started','legacy_unknown') and p_next_step='ban_confirmed'
    when 'reactivate' then v_action.auth_step in ('not_started','legacy_unknown') and p_next_step='unban_confirmed'
    when 'password_reset' then
      (v_action.auth_step='not_started' and p_next_step='ban_confirmed') or
      (v_action.auth_step='ban_confirmed' and p_next_step='password_updated') or
      (v_action.auth_step='password_updated' and p_next_step='unban_confirmed')
    else false end;
  if not v_allowed then raise exception 'INVALID_MEMBER_ACCOUNT_AUTH_STEP_TRANSITION' using errcode='22023'; end if;
  update public.tenant_member_account_actions set auth_step=p_next_step,auth_step_updated_at=now(),last_recovery_error_code=null
    where id=p_action_id and tenant_id=p_tenant_id returning * into v_action;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
    values(p_tenant_id,p_actor_user_id,'user','tenant.member_account_auth_step_recorded','tenant_membership',v_action.membership_id,
      v_action.reason,jsonb_build_object('account_action_id',p_action_id,'action_type',v_action.action_type,'auth_step',p_next_step));
  return jsonb_build_object('action_id',v_action.id,'auth_step',v_action.auth_step,'updated_at',v_action.auth_step_updated_at);
end;
$function$;

create or replace function public.platform_record_member_account_action_error(
  p_tenant_id uuid,p_action_id uuid,p_actor_user_id uuid,p_error_code text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_action public.tenant_member_account_actions%rowtype;
begin
  if p_error_code is null or p_error_code !~ '^[A-Z0-9_:-]{1,100}$' then
    raise exception 'INVALID_MEMBER_ACCOUNT_ERROR_CODE' using errcode='22023';
  end if;
  select * into v_action from public.tenant_member_account_actions
    where tenant_id=p_tenant_id and id=p_action_id for update;
  if not found then raise exception 'MEMBER_ACCOUNT_ACTION_NOT_FOUND' using errcode='P0002'; end if;
  if p_actor_user_id is null or p_actor_user_id<>v_action.actor_user_id then
    raise exception 'MEMBER_ACCOUNT_ACTION_ACTOR_MISMATCH' using errcode='42501';
  end if;
  if v_action.status<>'started' then raise exception 'MEMBER_ACCOUNT_ACTION_NOT_RECOVERABLE' using errcode='55000'; end if;
  update public.tenant_member_account_actions set last_recovery_error_code=p_error_code,
    recovery_status='pending',recovery_lease_expires_at=least(coalesce(recovery_lease_expires_at,now()),now()),
    last_recovery_attempt_at=now()
    where id=p_action_id and tenant_id=p_tenant_id returning * into v_action;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
    values(p_tenant_id,p_actor_user_id,'user','tenant.member_account_action_recovery_needed','tenant_membership',v_action.membership_id,
      v_action.reason,jsonb_build_object('account_action_id',p_action_id,'action_type',v_action.action_type,'error_code',p_error_code,'auth_step',v_action.auth_step));
  return jsonb_build_object('action_id',v_action.id,'recovery_status',v_action.recovery_status,'error_code',v_action.last_recovery_error_code);
end;
$function$;

create or replace function public.platform_claim_member_account_action_recovery(
  p_tenant_id uuid,p_action_id uuid,p_lease_token uuid,p_stale_after_seconds integer default 120
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_action public.tenant_member_account_actions%rowtype;
begin
  if p_lease_token is null or p_stale_after_seconds not between 60 and 3600 then
    raise exception 'INVALID_MEMBER_ACCOUNT_RECOVERY_CLAIM' using errcode='22023';
  end if;
  select * into v_action from public.tenant_member_account_actions
    where tenant_id=p_tenant_id and id=p_action_id for update skip locked;
  if not found then return null; end if;
  if v_action.status<>'started' or v_action.recovery_status<>'pending'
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

create or replace function public.platform_finish_member_account_action_recovery(
  p_tenant_id uuid,p_action_id uuid,p_lease_token uuid,p_outcome text,p_error_code text default null
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_action public.tenant_member_account_actions%rowtype; v_membership_status text;
begin
  select * into v_action from public.tenant_member_account_actions
    where tenant_id=p_tenant_id and id=p_action_id for update;
  if not found then raise exception 'MEMBER_ACCOUNT_ACTION_NOT_FOUND' using errcode='P0002'; end if;
  if v_action.status<>'started' or v_action.recovery_status<>'leased' or v_action.recovery_lease_token is distinct from p_lease_token
    or v_action.recovery_lease_expires_at is null or v_action.recovery_lease_expires_at<=now() then
    raise exception 'MEMBER_ACCOUNT_RECOVERY_LEASE_INVALID' using errcode='55000';
  end if;
  if p_outcome is null or p_outcome not in ('completed','retry','manual_review_required') then raise exception 'INVALID_MEMBER_ACCOUNT_RECOVERY_OUTCOME' using errcode='22023'; end if;
  if p_outcome<>'completed' and (p_error_code is null or p_error_code !~ '^[A-Z0-9_:-]{1,100}$') then
    raise exception 'MEMBER_ACCOUNT_RECOVERY_ERROR_REQUIRED' using errcode='22023';
  end if;
  if p_outcome='completed' then
    if (v_action.action_type='deactivate' and v_action.auth_step<>'ban_confirmed') or
       (v_action.action_type='reactivate' and v_action.auth_step<>'unban_confirmed') or
       (v_action.action_type='password_reset' and v_action.auth_step<>'unban_confirmed') then
      raise exception 'MEMBER_ACCOUNT_RECOVERY_STEP_INCOMPLETE' using errcode='55000';
    end if;
    if v_action.action_type='reactivate' then
      update public.tenant_memberships set status='active'
        where tenant_id=p_tenant_id and id=v_action.membership_id and status in ('revoked','suspended');
      if not found then raise exception 'MEMBER_REACTIVATION_MEMBERSHIP_STATE_MISMATCH' using errcode='55000'; end if;
      v_membership_status:='active';
    elsif v_action.action_type='deactivate' then v_membership_status:='revoked';
    else
      select status into v_membership_status from public.tenant_memberships where tenant_id=p_tenant_id and id=v_action.membership_id;
    end if;
    update public.tenant_member_account_actions set status='completed',completed_at=now(),recovery_status='recovered',
      recovery_lease_token=null,recovery_lease_expires_at=null,last_recovery_error_code=null
      where id=p_action_id and tenant_id=p_tenant_id returning * into v_action;
  elsif p_outcome='manual_review_required' then
    update public.tenant_member_account_actions set recovery_status='manual_review_required',
      recovery_lease_token=null,recovery_lease_expires_at=null,last_recovery_error_code=p_error_code
      where id=p_action_id and tenant_id=p_tenant_id returning * into v_action;
    select status into v_membership_status from public.tenant_memberships where tenant_id=p_tenant_id and id=v_action.membership_id;
  else
    update public.tenant_member_account_actions set recovery_status='pending',recovery_lease_token=null,
      recovery_lease_expires_at=now()+interval '2 minutes',last_recovery_error_code=p_error_code
      where id=p_action_id and tenant_id=p_tenant_id returning * into v_action;
    select status into v_membership_status from public.tenant_memberships where tenant_id=p_tenant_id and id=v_action.membership_id;
  end if;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
    values(p_tenant_id,null,'system','tenant.member_account_action_recovery_'||p_outcome,'tenant_membership',v_action.membership_id,
      v_action.reason,jsonb_build_object('account_action_id',p_action_id,'initiating_actor_user_id',v_action.actor_user_id,
        'target_user_id',v_action.target_user_id,'action_type',v_action.action_type,'auth_step',v_action.auth_step,
        'recovery_attempt_count',v_action.recovery_attempt_count,'error_code',p_error_code,'membership_status',v_membership_status));
  return jsonb_build_object('action_id',v_action.id,'status',v_action.status,'recovery_status',v_action.recovery_status,
    'auth_step',v_action.auth_step,'membership_status',v_membership_status,'last_error_code',v_action.last_recovery_error_code);
end;
$function$;

revoke all on function public.app_private_initialize_member_account_recovery() from public,anon,authenticated;
revoke all on function public.app_private_sync_member_account_recovery_status() from public,anon,authenticated;
revoke all on function public.platform_record_member_account_action_step(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.platform_record_member_account_action_error(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.platform_claim_member_account_action_recovery(uuid,uuid,uuid,integer) from public,anon,authenticated;
revoke all on function public.platform_finish_member_account_action_recovery(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.platform_record_member_account_action_step(uuid,uuid,uuid,text) to service_role;
grant execute on function public.platform_record_member_account_action_error(uuid,uuid,uuid,text) to service_role;
grant execute on function public.platform_claim_member_account_action_recovery(uuid,uuid,uuid,integer) to service_role;
grant execute on function public.platform_finish_member_account_action_recovery(uuid,uuid,uuid,text,text) to service_role;
