-- Phase 44: stop claiming new background work for suspended/closed tenants.
-- Existing leased work is allowed to expire and can resume if the tenant is
-- reactivated; no tenant payload is deleted or dead-lettered by suspension.

create or replace function public.claim_processing_jobs(p_worker_id text,p_limit integer default 5,p_lease_seconds integer default 90)
returns setof public.jobs language plpgsql security definer set search_path=pg_catalog,public as $function$
begin
 if length(trim(coalesce(p_worker_id,'')))<3 then raise exception 'INVALID_WORKER_ID' using errcode='22023';end if;
 if p_limit<1 or p_limit>25 or p_lease_seconds<15 or p_lease_seconds>900 then raise exception 'INVALID_CLAIM_LIMIT_OR_LEASE' using errcode='22023';end if;
 update public.jobs j set status='dead_letter',lease_owner=null,lease_expires_at=null,last_error_code=coalesce(j.last_error_code,'LEASE_EXPIRED_MAX_ATTEMPTS'),updated_at=now()
 where j.status='leased' and j.lease_expires_at<=now() and j.attempts>=j.max_attempts
  and exists(select 1 from public.tenants t where t.id=j.tenant_id and t.status='active')
  and not (j.entity_type='inbound_event' and exists(select 1 from public.inbound_events e where e.id=j.entity_id and e.tenant_id=j.tenant_id and e.provider='manual'));
 return query with candidates as (
  select j.id from public.jobs j join public.tenants t on t.id=j.tenant_id and t.status='active'
  where j.attempts<j.max_attempts and ((j.status in ('queued','retry_wait') and j.available_at<=now()) or (j.status='leased' and j.lease_expires_at<=now()))
   and not (j.entity_type='inbound_event' and exists(select 1 from public.inbound_events e where e.id=j.entity_id and e.tenant_id=j.tenant_id and e.provider='manual'))
  order by j.available_at,j.created_at for update of j skip locked limit p_limit
 ) update public.jobs j set status='leased',attempts=j.attempts+1,lease_owner=trim(p_worker_id),lease_expires_at=now()+make_interval(secs=>p_lease_seconds),heartbeat_at=now(),updated_at=now()
 from candidates c where j.id=c.id returning j.*;
end;$function$;

create or replace function public.claim_attachment_ingest_jobs(p_worker_id text,p_limit integer default 5,p_lease_seconds integer default 90)
returns setof public.jobs language plpgsql security definer set search_path=pg_catalog,public as $function$
begin
 if length(trim(coalesce(p_worker_id,'')))<3 then raise exception 'INVALID_WORKER_ID' using errcode='22023';end if;
 if p_limit<1 or p_limit>25 or p_lease_seconds<15 or p_lease_seconds>900 then raise exception 'INVALID_CLAIM_LIMIT_OR_LEASE' using errcode='22023';end if;
 update public.jobs j set status='dead_letter',lease_owner=null,lease_expires_at=null,last_error_code=coalesce(j.last_error_code,'LEASE_EXPIRED_MAX_ATTEMPTS'),updated_at=now()
 where j.status='leased' and j.lease_expires_at<=now() and j.attempts>=j.max_attempts and j.entity_type='inbound_event' and j.stage='attachment_ingest'
  and exists(select 1 from public.tenants t where t.id=j.tenant_id and t.status='active')
  and exists(select 1 from public.inbound_events e where e.id=j.entity_id and e.tenant_id=j.tenant_id and e.provider<>'manual');
 return query with candidates as (
  select j.id from public.jobs j join public.tenants t on t.id=j.tenant_id and t.status='active'
  join public.inbound_events e on e.id=j.entity_id and e.tenant_id=j.tenant_id
  where j.entity_type='inbound_event' and j.stage='attachment_ingest' and e.provider<>'manual' and j.attempts<j.max_attempts
   and ((j.status in ('queued','retry_wait') and j.available_at<=now()) or (j.status='leased' and j.lease_expires_at<=now()))
  order by j.available_at,j.created_at for update of j skip locked limit p_limit
 ) update public.jobs j set status='leased',attempts=j.attempts+1,lease_owner=trim(p_worker_id),lease_expires_at=now()+make_interval(secs=>p_lease_seconds),heartbeat_at=now(),updated_at=now()
 from candidates c where j.id=c.id returning j.*;
end;$function$;

create or replace function public.claim_integration_sync_jobs(p_worker_id text,p_limit integer default 5,p_lease_seconds integer default 90)
returns setof public.jobs language plpgsql security definer set search_path=pg_catalog,public as $function$
begin
 if length(trim(coalesce(p_worker_id,'')))<3 then raise exception 'INVALID_WORKER_ID' using errcode='22023';end if;
 if p_limit<1 or p_limit>25 or p_lease_seconds<15 or p_lease_seconds>900 then raise exception 'INVALID_CLAIM_LIMIT_OR_LEASE' using errcode='22023';end if;
 update public.jobs j set status='dead_letter',lease_owner=null,lease_expires_at=null,last_error_code=coalesce(j.last_error_code,'LEASE_EXPIRED_MAX_ATTEMPTS'),updated_at=now()
 where j.status='leased' and j.lease_expires_at<=now() and j.attempts>=j.max_attempts and j.entity_type='integration_sync_request' and j.stage='integration_sync'
  and exists(select 1 from public.tenants t where t.id=j.tenant_id and t.status='active');
 return query with candidates as (
  select j.id from public.jobs j join public.tenants t on t.id=j.tenant_id and t.status='active'
  join public.integration_sync_requests r on r.id=j.entity_id and r.tenant_id=j.tenant_id
  where j.entity_type='integration_sync_request' and j.stage='integration_sync' and j.attempts<j.max_attempts
   and ((j.status in ('queued','retry_wait') and j.available_at<=now()) or (j.status='leased' and j.lease_expires_at<=now()))
   and not exists(select 1 from public.jobs active_job join public.integration_sync_requests active_request on active_request.id=active_job.entity_id and active_request.tenant_id=active_job.tenant_id
    where active_request.integration_id=r.integration_id and active_job.entity_type='integration_sync_request' and active_job.stage='integration_sync' and active_job.status='leased' and active_job.lease_expires_at>now())
   and j.id=(select earliest.id from public.jobs earliest join public.integration_sync_requests er on er.id=earliest.entity_id and er.tenant_id=earliest.tenant_id
    where er.integration_id=r.integration_id and earliest.entity_type='integration_sync_request' and earliest.stage='integration_sync' and earliest.attempts<earliest.max_attempts
     and ((earliest.status in ('queued','retry_wait') and earliest.available_at<=now()) or (earliest.status='leased' and earliest.lease_expires_at<=now()))
    order by earliest.created_at,earliest.id limit 1)
  order by j.available_at,j.created_at for update of j skip locked limit p_limit
 ) update public.jobs j set status='leased',attempts=j.attempts+1,lease_owner=trim(p_worker_id),lease_expires_at=now()+make_interval(secs=>p_lease_seconds),heartbeat_at=now(),updated_at=now()
 from candidates c where j.id=c.id returning j.*;
end;$function$;

create or replace function public.claim_document_processing_jobs(p_worker_id text,p_limit integer default 2,p_lease_seconds integer default 120)
returns setof public.jobs language plpgsql security definer set search_path=pg_catalog,public as $function$
begin
 if length(trim(coalesce(p_worker_id,'')))<3 then raise exception 'INVALID_WORKER_ID' using errcode='22023';end if;
 if p_limit<1 or p_limit>10 or p_lease_seconds<30 or p_lease_seconds>900 then raise exception 'INVALID_CLAIM_LIMIT_OR_LEASE' using errcode='22023';end if;
 with exhausted as (update public.jobs j set status='dead_letter',lease_owner=null,lease_expires_at=null,last_error_code=coalesce(j.last_error_code,'PROCESSING_MAX_ATTEMPTS'),updated_at=now()
  where j.entity_type='document_processing_run' and j.stage='document_processing' and j.status='leased' and j.lease_expires_at<=now() and j.attempts>=j.max_attempts
   and exists(select 1 from public.tenants t where t.id=j.tenant_id and t.status='active') returning j.tenant_id,j.entity_id)
 update public.document_processing_runs r set status='failed',error_code='PROCESSING_MAX_ATTEMPTS',completed_at=now() from exhausted e
 where r.id=e.entity_id and r.tenant_id=e.tenant_id and r.status in ('queued','running');
 return query with candidates as (
  select j.id,j.tenant_id,j.entity_id from public.jobs j join public.tenants t on t.id=j.tenant_id and t.status='active'
  join public.document_processing_runs r on r.id=j.entity_id and r.tenant_id=j.tenant_id
  where j.entity_type='document_processing_run' and j.stage='document_processing' and j.attempts<j.max_attempts
   and ((j.status in ('queued','retry_wait') and j.available_at<=now() and r.status='queued') or (j.status='leased' and j.lease_expires_at<=now() and r.status in ('queued','running')))
  order by j.available_at,j.created_at for update of j skip locked limit p_limit
 ),claimed as (update public.jobs j set status='leased',attempts=j.attempts+1,lease_owner=trim(p_worker_id),lease_expires_at=now()+make_interval(secs=>p_lease_seconds),heartbeat_at=now(),updated_at=now()
  from candidates c where j.id=c.id returning j.*),recovered_runs as (
  update public.document_processing_runs r set status='queued',started_at=null,error_code=null,completed_at=null from claimed j
  where r.id=j.entity_id and r.tenant_id=j.tenant_id and r.status='running' returning r.id)
 select c.* from claimed c;
end;$function$;

create or replace function public.claim_notification_outbox(p_worker_id text,p_limit integer default 10,p_lease_seconds integer default 90)
returns table(event_id uuid,tenant_id uuid,integration_id uuid,event_type text,payload jsonb,correlation_id text,lease_token uuid,publish_attempts integer,channel text,provider text,recipient text,template_name text,template_language text)
language plpgsql security definer set search_path='' as $function$
begin
 if p_worker_id is null or length(p_worker_id) not between 1 and 128 or p_limit is null or p_limit not between 1 and 50 or p_lease_seconds is null or p_lease_seconds not between 30 and 300 then raise exception 'INVALID_NOTIFICATION_OUTBOX_CLAIM_ARGUMENTS' using errcode='22023';end if;
 update public.outbox o set dead_lettered_at=now(),lease_token=null,lease_expires_at=null,last_error_code='NOTIFICATION_EXPIRED'
 where o.event_type='shipment.missing_information_requested' and o.published_at is null and o.dead_lettered_at is null and o.created_at<now()-interval '30 days'
;
 return query with candidates as (
  select o.id from public.outbox o join public.tenants t on t.id=o.tenant_id and t.status='active'
  join public.tenant_notification_routes r on r.tenant_id=o.tenant_id and r.enabled=true
  join public.integrations i on i.id=r.integration_id and i.tenant_id=r.tenant_id and i.status='active'
  where o.event_type='shipment.missing_information_requested' and o.published_at is null and o.dead_lettered_at is null and o.created_at>=now()-interval '30 days'
   and o.available_at<=now() and o.next_attempt_at<=now() and (o.lease_expires_at is null or o.lease_expires_at<now())
  order by o.available_at,o.created_at for update of o skip locked limit p_limit
 ),claimed as (update public.outbox o set lease_token=gen_random_uuid(),lease_expires_at=now()+make_interval(secs=>p_lease_seconds),publish_attempts=o.publish_attempts+1,last_attempt_at=now()
  from candidates c where o.id=c.id returning o.id,o.tenant_id,o.event_type,o.payload,o.correlation_id,o.lease_token,o.publish_attempts)
 select c.id,c.tenant_id,r.integration_id,c.event_type,c.payload,c.correlation_id,c.lease_token,c.publish_attempts,r.channel,r.provider,r.recipient,r.template_name,r.template_language
 from claimed c join public.tenant_notification_routes r on r.tenant_id=c.tenant_id and r.enabled=true
 join public.integrations i on i.id=r.integration_id and i.tenant_id=r.tenant_id and i.status='active';
end;$function$;

revoke all on function public.claim_processing_jobs(text,integer,integer) from public,anon,authenticated;
revoke all on function public.claim_attachment_ingest_jobs(text,integer,integer) from public,anon,authenticated;
revoke all on function public.claim_integration_sync_jobs(text,integer,integer) from public,anon,authenticated;
revoke all on function public.claim_document_processing_jobs(text,integer,integer) from public,anon,authenticated;
revoke all on function public.claim_notification_outbox(text,integer,integer) from public,anon,authenticated;
grant execute on function public.claim_processing_jobs(text,integer,integer) to service_role;
grant execute on function public.claim_attachment_ingest_jobs(text,integer,integer) to service_role;
grant execute on function public.claim_integration_sync_jobs(text,integer,integer) to service_role;
grant execute on function public.claim_document_processing_jobs(text,integer,integer) to service_role;
grant execute on function public.claim_notification_outbox(text,integer,integer) to service_role;
