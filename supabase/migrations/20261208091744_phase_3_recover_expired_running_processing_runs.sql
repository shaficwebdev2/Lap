-- Recover processing runs left in "running" after a worker disappears.
-- The job lease is the authority: only an expired lease may be reclaimed.
create or replace function public.claim_document_processing_jobs(
  p_worker_id text, p_limit integer default 2, p_lease_seconds integer default 120
)
returns setof public.jobs
language plpgsql security definer set search_path = pg_catalog, public
as $function$
begin
  if length(trim(coalesce(p_worker_id, ''))) < 3 then
    raise exception 'INVALID_WORKER_ID' using errcode = '22023';
  end if;
  if p_limit < 1 or p_limit > 10 or p_lease_seconds < 30 or p_lease_seconds > 900 then
    raise exception 'INVALID_CLAIM_LIMIT_OR_LEASE' using errcode = '22023';
  end if;

  with exhausted as (
    update public.jobs j
       set status = 'dead_letter', lease_owner = null, lease_expires_at = null,
           last_error_code = coalesce(j.last_error_code, 'PROCESSING_MAX_ATTEMPTS'), updated_at = now()
     where j.entity_type = 'document_processing_run' and j.stage = 'document_processing'
       and j.status = 'leased' and j.lease_expires_at <= now() and j.attempts >= j.max_attempts
     returning j.tenant_id, j.entity_id
  )
  update public.document_processing_runs r
     set status = 'failed', error_code = 'PROCESSING_MAX_ATTEMPTS', completed_at = now()
    from exhausted e
   where r.id = e.entity_id and r.tenant_id = e.tenant_id and r.status in ('queued', 'running');

  return query
  with candidates as (
    select j.id, j.tenant_id, j.entity_id
      from public.jobs j
      join public.document_processing_runs r
        on r.id = j.entity_id and r.tenant_id = j.tenant_id
     where j.entity_type = 'document_processing_run'
       and j.stage = 'document_processing'
       and j.attempts < j.max_attempts
       and (
         (j.status in ('queued', 'retry_wait') and j.available_at <= now() and r.status = 'queued')
         or
         (j.status = 'leased' and j.lease_expires_at <= now() and r.status in ('queued', 'running'))
       )
     order by j.available_at, j.created_at
     for update of j skip locked
     limit p_limit
  ),
  claimed as (
    update public.jobs j
       set status = 'leased',
           attempts = j.attempts + 1,
           lease_owner = trim(p_worker_id),
           lease_expires_at = now() + make_interval(secs => p_lease_seconds),
           heartbeat_at = now(),
           updated_at = now()
      from candidates c
     where j.id = c.id
    returning j.*
  ),
  recovered_runs as (
    update public.document_processing_runs r
       set status = 'queued', started_at = null, error_code = null, completed_at = null
      from claimed j
     where r.id = j.entity_id and r.tenant_id = j.tenant_id and r.status = 'running'
    returning r.id
  )
  select c.* from claimed c;
end;
$function$;
revoke all on function public.claim_document_processing_jobs(text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_document_processing_jobs(text, integer, integer) to service_role;
