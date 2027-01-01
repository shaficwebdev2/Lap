begin;

-- Consent withdrawal pauses every affected workspace and invalidates queued,
-- retrying and leased jobs in the same transaction. Workers cannot heartbeat
-- or start a job after the withdrawal commits.
create or replace function public.platform_withdraw_prospect_consent(
  p_actor_user_id uuid,p_consent_id uuid,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_consent public.platform_prospect_consents%rowtype;v_cancelled integer:=0;
begin
  if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id and deleted_at is null) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then raise exception 'PROSPECT_CONSENT_WITHDRAWAL_REASON_REQUIRED' using errcode='22023'; end if;
  select * into v_consent from public.platform_prospect_consents where id=p_consent_id for update;
  if not found then raise exception 'PROSPECT_CONSENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_consent.status<>'active' then raise exception 'PROSPECT_CONSENT_NOT_ACTIVE' using errcode='55000'; end if;
  update public.platform_prospect_consents set status='withdrawn',withdrawn_at=now(),withdrawal_reason=btrim(p_reason)
    where id=p_consent_id returning * into v_consent;
  update public.platform_demo_workspaces set status='paused',updated_at=now()
    where consent_id=p_consent_id and status in ('provisioning','ready');
  update public.platform_demo_processing_jobs set status='cancelled',lease_owner=null,lease_expires_at=null,
    last_error_code='PROSPECT_CONSENT_WITHDRAWN',updated_at=now()
    where consent_id=p_consent_id and status in ('queued','retry_wait','leased');
  get diagnostics v_cancelled=row_count;
  update public.platform_demo_processing_runs set status='failed',error_code='PROSPECT_CONSENT_WITHDRAWN',finished_at=now(),updated_at=now()
    where consent_id=p_consent_id and status in ('queued','running');
  insert into public.platform_prospect_events(prospect_id,actor_user_id,event_type,metadata)
  values(v_consent.prospect_id,p_actor_user_id,'consent_withdrawn',jsonb_build_object('consent_id',p_consent_id,
    'reason',btrim(p_reason),'processing_jobs_cancelled',v_cancelled,'processing_stopped',true));
  return to_jsonb(v_consent)||jsonb_build_object('processing_jobs_cancelled',v_cancelled,'processing_stopped',true);
end;
$function$;

create or replace function public.platform_heartbeat_demo_processing_job(
  p_job_id uuid,p_worker_id text,p_lease_seconds integer default 120
) returns boolean language plpgsql security definer set search_path=''
as $function$
declare v_count integer;
begin
  if p_lease_seconds not between 30 and 300 then raise exception 'INVALID_DEMO_WORKER_LEASE' using errcode='22023'; end if;
  update public.platform_demo_processing_jobs j set lease_expires_at=now()+make_interval(secs=>p_lease_seconds),updated_at=now()
  where j.id=p_job_id and j.status='leased' and j.lease_owner=p_worker_id and j.lease_expires_at>now()
    and exists(select 1 from public.platform_demo_workspaces w
      join public.platform_prospect_consents c on c.id=w.consent_id
      where w.id=j.demo_workspace_id and w.consent_id=j.consent_id and w.status='ready'
        and w.legal_hold=false and w.expires_at>now() and c.status='active'
        and (c.expires_at is null or c.expires_at>now())
        and array['receive','store','process','display','retain']::text[] <@ c.permitted_scopes);
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$function$;

create or replace function public.platform_start_demo_processing_job(p_job_id uuid,p_worker_id text)
returns boolean language plpgsql security definer set search_path=''
as $function$
declare v_job public.platform_demo_processing_jobs%rowtype;v_count integer;
begin
  select * into v_job from public.platform_demo_processing_jobs where id=p_job_id for update;
  if not found or v_job.status<>'leased' or v_job.lease_owner<>p_worker_id or v_job.lease_expires_at<=now() then return false; end if;
  if not exists(select 1 from public.platform_demo_workspaces w
    join public.platform_prospect_consents c on c.id=w.consent_id
    where w.id=v_job.demo_workspace_id and w.consent_id=v_job.consent_id and w.status='ready'
      and w.legal_hold=false and w.expires_at>now() and c.status='active'
      and (c.expires_at is null or c.expires_at>now())
      and array['receive','store','process','display','retain']::text[] <@ c.permitted_scopes) then return false; end if;
  update public.platform_demo_processing_runs set status='running',started_at=coalesce(started_at,now()),updated_at=now()
    where job_id=p_job_id and status='queued';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$function$;

revoke all on function public.platform_withdraw_prospect_consent(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.platform_heartbeat_demo_processing_job(uuid,text,integer) from public,anon,authenticated;
revoke all on function public.platform_start_demo_processing_job(uuid,text) from public,anon,authenticated;
grant execute on function public.platform_withdraw_prospect_consent(uuid,uuid,text) to service_role;
grant execute on function public.platform_heartbeat_demo_processing_job(uuid,text,integer) to service_role;
grant execute on function public.platform_start_demo_processing_job(uuid,text) to service_role;

commit;
