-- Manual uploads are stored in the authenticated request path, not by provider
-- workers. Keep their jobs out of provider polling and close them only after all
-- original objects have been confirmed in private Storage.
create or replace function public.claim_processing_jobs(
  p_worker_id text, p_limit integer default 5, p_lease_seconds integer default 90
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
    and not (j.entity_type='inbound_event' and exists (
      select 1 from public.inbound_events e where e.id=j.entity_id and e.tenant_id=j.tenant_id and e.provider='manual'
    ));
  return query
  with candidates as (
    select j.id from public.jobs j
    where j.attempts<j.max_attempts
      and ((j.status in ('queued','retry_wait') and j.available_at<=now())
        or (j.status='leased' and j.lease_expires_at<=now()))
      and not (j.entity_type='inbound_event' and exists (
        select 1 from public.inbound_events e where e.id=j.entity_id and e.tenant_id=j.tenant_id and e.provider='manual'
      ))
    order by j.available_at,j.created_at for update skip locked limit p_limit
  )
  update public.jobs j set status='leased',attempts=j.attempts+1,lease_owner=trim(p_worker_id),
    lease_expires_at=now()+make_interval(secs=>p_lease_seconds),heartbeat_at=now(),updated_at=now()
  from candidates c where j.id=c.id returning j.*;
end;
$function$;
revoke all on function public.claim_processing_jobs(text,integer,integer) from public,anon,authenticated;
grant execute on function public.claim_processing_jobs(text,integer,integer) to service_role;

create or replace function public.complete_manual_upload_intake(p_tenant_id uuid,p_event_id uuid)
returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_job_id uuid; v_job_status text; v_attachment_count integer; v_pending_count integer;
begin
  if p_tenant_id is null or p_event_id is null then raise exception 'TENANT_AND_EVENT_REQUIRED' using errcode='22023'; end if;
  if not exists(select 1 from public.inbound_events e where e.id=p_event_id and e.tenant_id=p_tenant_id and e.provider='manual') then
    raise exception 'MANUAL_EVENT_NOT_FOUND' using errcode='P0002';
  end if;
  select count(*),count(*) filter(where a.status<>'stored' or a.storage_object_key is null)
    into v_attachment_count,v_pending_count
    from public.inbound_attachments a where a.tenant_id=p_tenant_id and a.inbound_event_id=p_event_id;
  if v_attachment_count<1 or v_pending_count>0 then raise exception 'MANUAL_ATTACHMENTS_NOT_FULLY_STORED' using errcode='23514'; end if;
  select j.id,j.status into v_job_id,v_job_status from public.jobs j
    where j.tenant_id=p_tenant_id and j.entity_type='inbound_event' and j.entity_id=p_event_id and j.stage='attachment_ingest';
  if v_job_id is null then raise exception 'MANUAL_INTAKE_JOB_NOT_FOUND' using errcode='P0002'; end if;
  if v_job_status='succeeded' then return true; end if;
  update public.jobs set status='succeeded',lease_owner=null,lease_expires_at=null,updated_at=now()
    where id=v_job_id and status in ('queued','retry_wait','dead_letter');
  return found;
end;
$function$;
revoke all on function public.complete_manual_upload_intake(uuid,uuid) from public,anon,authenticated;
grant execute on function public.complete_manual_upload_intake(uuid,uuid) to service_role;
