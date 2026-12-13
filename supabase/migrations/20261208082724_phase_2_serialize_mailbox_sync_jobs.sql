-- Serialize mailbox history work per integration to prevent concurrent cursor
-- advancement/regression and duplicate mailbox API work across worker instances.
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
    join public.integration_sync_requests r on r.id=j.entity_id and r.tenant_id=j.tenant_id
    where j.entity_type='integration_sync_request' and j.stage='integration_sync' and j.attempts<j.max_attempts
      and ((j.status in ('queued','retry_wait') and j.available_at<=now())
        or (j.status='leased' and j.lease_expires_at<=now()))
      and not exists (
        select 1 from public.jobs active_job
        join public.integration_sync_requests active_request
          on active_request.id=active_job.entity_id and active_request.tenant_id=active_job.tenant_id
        where active_request.integration_id=r.integration_id
          and active_job.entity_type='integration_sync_request' and active_job.stage='integration_sync'
          and active_job.status='leased' and active_job.lease_expires_at>now()
      )
      and j.id = (
        select earliest.id from public.jobs earliest
        join public.integration_sync_requests earliest_request
          on earliest_request.id=earliest.entity_id and earliest_request.tenant_id=earliest.tenant_id
        where earliest_request.integration_id=r.integration_id
          and earliest.entity_type='integration_sync_request' and earliest.stage='integration_sync'
          and earliest.attempts<earliest.max_attempts
          and ((earliest.status in ('queued','retry_wait') and earliest.available_at<=now())
            or (earliest.status='leased' and earliest.lease_expires_at<=now()))
        order by earliest.created_at,earliest.id limit 1
      )
    order by j.available_at,j.created_at for update of j skip locked limit p_limit
  )
  update public.jobs j set status='leased',attempts=j.attempts+1,lease_owner=trim(p_worker_id),
    lease_expires_at=now()+make_interval(secs=>p_lease_seconds),heartbeat_at=now(),updated_at=now()
  from candidates c where j.id=c.id returning j.*;
end;
$function$;
revoke all on function public.claim_integration_sync_jobs(text,integer,integer) from public,anon,authenticated;
grant execute on function public.claim_integration_sync_jobs(text,integer,integer) to service_role;
