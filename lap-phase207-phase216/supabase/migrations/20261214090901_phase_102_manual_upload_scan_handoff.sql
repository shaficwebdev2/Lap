-- Phase 102: let fully stored manual uploads enter the same scan/receipt worker
-- path as provider intake. Incomplete manual uploads remain queued until the
-- HTTP retry has committed every original object and its metadata.
create or replace function public.claim_attachment_ingest_jobs(
  p_worker_id text,
  p_limit integer default 5,
  p_lease_seconds integer default 90
)
returns setof public.jobs
language plpgsql security definer set search_path = pg_catalog, public
as $function$
begin
  if length(trim(coalesce(p_worker_id,''))) < 3 then
    raise exception 'INVALID_WORKER_ID' using errcode = '22023';
  end if;
  if p_limit < 1 or p_limit > 25 or p_lease_seconds < 15 or p_lease_seconds > 900 then
    raise exception 'INVALID_CLAIM_LIMIT_OR_LEASE' using errcode = '22023';
  end if;

  update public.jobs j
     set status = 'dead_letter', lease_owner = null, lease_expires_at = null,
         last_error_code = coalesce(j.last_error_code,'LEASE_EXPIRED_MAX_ATTEMPTS'), updated_at = now()
   where j.status = 'leased' and j.lease_expires_at <= now() and j.attempts >= j.max_attempts
     and j.entity_type = 'inbound_event' and j.stage = 'attachment_ingest'
     and exists (select 1 from public.tenants t where t.id = j.tenant_id and t.status = 'active');

  return query
  with candidates as (
    select j.id
      from public.jobs j
      join public.tenants t on t.id = j.tenant_id and t.status = 'active'
      join public.inbound_events e on e.id = j.entity_id and e.tenant_id = j.tenant_id
     where j.entity_type = 'inbound_event' and j.stage = 'attachment_ingest'
       and j.attempts < j.max_attempts
       and ((j.status in ('queued','retry_wait') and j.available_at <= now())
         or (j.status = 'leased' and j.lease_expires_at <= now()))
       and (
         e.provider <> 'manual'
         or (
           exists (
             select 1 from public.inbound_attachments a
              where a.tenant_id = e.tenant_id and a.inbound_event_id = e.id
           )
           and not exists (
             select 1 from public.inbound_attachments a
              where a.tenant_id = e.tenant_id and a.inbound_event_id = e.id
                and (a.status <> 'stored' or a.storage_object_key is null)
           )
         )
       )
     order by j.available_at, j.created_at
     for update of j skip locked
     limit p_limit
  )
  update public.jobs j
     set status = 'leased', attempts = j.attempts + 1, lease_owner = trim(p_worker_id),
         lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         heartbeat_at = now(), updated_at = now()
    from candidates c
   where j.id = c.id
  returning j.*;
end;
$function$;

revoke all on function public.claim_attachment_ingest_jobs(text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_attachment_ingest_jobs(text, integer, integer) to service_role;
