-- Persist mailbox notifications and enqueue integration-scoped sync jobs so
-- webhook requests never perform unbounded mailbox/history API work.
create table if not exists public.integration_sync_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  integration_id uuid not null,
  provider text not null check (provider in ('gmail','microsoft_graph')),
  notification_key text not null,
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  status text not null default 'queued' check (status in ('queued','succeeded')),
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  constraint integration_sync_requests_integration_fkey
    foreign key (tenant_id,integration_id)
    references public.integrations(tenant_id,id) on delete cascade,
  constraint integration_sync_requests_unique unique (tenant_id,integration_id,notification_key)
);
alter table public.integration_sync_requests enable row level security;
revoke all on table public.integration_sync_requests from public,anon,authenticated;
grant all on table public.integration_sync_requests to service_role;

create or replace function public.register_integration_sync_request(
  p_tenant_id uuid,p_integration_id uuid,p_provider text,p_notification_key text,p_payload jsonb
)
returns table(request_id uuid,job_id uuid,duplicate boolean)
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_config_version integer; v_request_id uuid; v_job_id uuid; v_existing_payload jsonb;
begin
  if p_tenant_id is null or p_integration_id is null then raise exception 'SYNC_TENANT_AND_INTEGRATION_REQUIRED' using errcode='22023'; end if;
  if p_provider not in ('gmail','microsoft_graph') then raise exception 'SYNC_PROVIDER_UNSUPPORTED' using errcode='22023'; end if;
  if length(trim(coalesce(p_notification_key,'')))<1 or length(p_notification_key)>512 then raise exception 'SYNC_NOTIFICATION_KEY_INVALID' using errcode='22023'; end if;
  if p_payload is null or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'SYNC_PAYLOAD_INVALID' using errcode='22023'; end if;
  select i.config_version into v_config_version from public.integrations i
    where i.id=p_integration_id and i.tenant_id=p_tenant_id and i.provider=p_provider and i.channel='email' and i.status='active' for share;
  if not found then raise exception 'ACTIVE_EMAIL_INTEGRATION_NOT_FOUND' using errcode='23503'; end if;
  insert into public.integration_sync_requests(tenant_id,integration_id,provider,notification_key,payload)
    values(p_tenant_id,p_integration_id,p_provider,trim(p_notification_key),p_payload)
    on conflict(tenant_id,integration_id,notification_key) do nothing returning id into v_request_id;
  if v_request_id is null then
    select r.id,r.payload into v_request_id,v_existing_payload from public.integration_sync_requests r
      where r.tenant_id=p_tenant_id and r.integration_id=p_integration_id and r.notification_key=trim(p_notification_key);
    if v_existing_payload is distinct from p_payload then raise exception 'SYNC_IDEMPOTENCY_PAYLOAD_MISMATCH' using errcode='23505'; end if;
    select j.id into v_job_id from public.jobs j where j.tenant_id=p_tenant_id
      and j.entity_type='integration_sync_request' and j.entity_id=v_request_id and j.stage='integration_sync';
    if v_job_id is null then raise exception 'SYNC_JOB_NOT_FOUND' using errcode='23505'; end if;
    return query select v_request_id,v_job_id,true; return;
  end if;
  insert into public.jobs(tenant_id,entity_type,entity_id,stage,input_version,config_version,idempotency_key,status,attempts,max_attempts,available_at)
    values(p_tenant_id,'integration_sync_request',v_request_id,'integration_sync',1,v_config_version,
      'integration_sync_request:'||v_request_id::text||':integration_sync:i1:c'||v_config_version::text,'queued',0,20,now())
    returning id into v_job_id;
  return query select v_request_id,v_job_id,false;
end;
$function$;
revoke all on function public.register_integration_sync_request(uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.register_integration_sync_request(uuid,uuid,text,text,jsonb) to service_role;

create or replace function public.claim_integration_sync_jobs(
  p_worker_id text,p_limit integer default 5,p_lease_seconds integer default 90
)
returns setof public.jobs
language plpgsql security definer set search_path = pg_catalog, public
as $function$
begin
  if length(trim(coalesce(p_worker_id,'')))<3 then raise exception 'INVALID_WORKER_ID' using errcode='22023'; end if;
  if p_limit<1 or p_limit>25 or p_lease_seconds<15 or p_lease_seconds>900 then raise exception 'INVALID_CLAIM_LIMIT_OR_LEASE' using errcode='22023'; end if;
  update public.jobs j set status='dead_letter',lease_owner=null,lease_expires_at=null,
    last_error_code=coalesce(j.last_error_code,'LEASE_EXPIRED_MAX_ATTEMPTS'),updated_at=now()
  where j.status='leased' and j.lease_expires_at<=now() and j.attempts>=j.max_attempts
    and j.entity_type='integration_sync_request' and j.stage='integration_sync';
  return query
  with candidates as (
    select j.id from public.jobs j
    where j.entity_type='integration_sync_request' and j.stage='integration_sync' and j.attempts<j.max_attempts
      and ((j.status in ('queued','retry_wait') and j.available_at<=now())
        or (j.status='leased' and j.lease_expires_at<=now()))
    order by j.available_at,j.created_at for update skip locked limit p_limit
  )
  update public.jobs j set status='leased',attempts=j.attempts+1,lease_owner=trim(p_worker_id),
    lease_expires_at=now()+make_interval(secs=>p_lease_seconds),heartbeat_at=now(),updated_at=now()
  from candidates c where j.id=c.id returning j.*;
end;
$function$;
revoke all on function public.claim_integration_sync_jobs(text,integer,integer) from public,anon,authenticated;
grant execute on function public.claim_integration_sync_jobs(text,integer,integer) to service_role;
