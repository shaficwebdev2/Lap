-- Phase 1B: atomic inbound registration and durable worker leases.
-- Non-destructive: adds functions only; existing tables and data are preserved.

create or replace function public.register_inbound_intake(
  p_tenant_id uuid,
  p_integration_id uuid,
  p_provider text,
  p_provider_event_id text,
  p_idempotency_key text,
  p_channel text,
  p_payload_metadata jsonb,
  p_correlation_id text,
  p_attachment jsonb,
  p_job_stage text default 'attachment_ingest'
)
returns table(inbound_event_id uuid, attachment_id uuid, job_id uuid, duplicate boolean)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_config_version integer;
  v_event_id uuid;
  v_attachment_id uuid;
  v_job_id uuid;
  v_filename text;
  v_size bigint;
begin
  if p_tenant_id is null or p_integration_id is null then
    raise exception 'TENANT_AND_INTEGRATION_REQUIRED' using errcode = '22023';
  end if;
  if p_channel not in ('whatsapp','email','manual') then
    raise exception 'UNSUPPORTED_CHANNEL' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_provider_event_id,''))) = 0 or length(trim(coalesce(p_idempotency_key,''))) = 0 then
    raise exception 'EVENT_AND_IDEMPOTENCY_KEYS_REQUIRED' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_payload_metadata,'{}'::jsonb)) <> 'object' then
    raise exception 'PAYLOAD_METADATA_MUST_BE_OBJECT' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_attachment,'{}'::jsonb)) <> 'object' then
    raise exception 'ATTACHMENT_MUST_BE_OBJECT' using errcode = '22023';
  end if;
  v_filename := nullif(trim(p_attachment->>'original_filename'),'');
  if v_filename is null then
    raise exception 'ATTACHMENT_FILENAME_REQUIRED' using errcode = '22023';
  end if;
  if coalesce(p_attachment->>'declared_size_bytes','') <> '' then
    v_size := (p_attachment->>'declared_size_bytes')::bigint;
    if v_size < 0 then raise exception 'INVALID_ATTACHMENT_SIZE' using errcode = '22023'; end if;
  end if;

  select i.config_version into v_config_version
  from public.integrations i
  where i.id = p_integration_id
    and i.tenant_id = p_tenant_id
    and i.channel = p_channel
    and i.provider = p_provider
    and i.status = 'active'
  for share;
  if not found then
    raise exception 'ACTIVE_INTEGRATION_NOT_FOUND' using errcode = '23503';
  end if;

  insert into public.inbound_events(
    tenant_id,integration_id,provider,provider_event_id,idempotency_key,
    channel,received_at,payload_metadata,status,correlation_id
  ) values (
    p_tenant_id,p_integration_id,p_provider,trim(p_provider_event_id),trim(p_idempotency_key),
    p_channel,now(),coalesce(p_payload_metadata,'{}'::jsonb),'registered',
    coalesce(nullif(trim(p_correlation_id),''),gen_random_uuid()::text)
  ) on conflict (tenant_id,idempotency_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select e.id,a.id,j.id into v_event_id,v_attachment_id,v_job_id
    from public.inbound_events e
    left join public.inbound_attachments a on a.tenant_id=e.tenant_id and a.inbound_event_id=e.id
    left join public.jobs j on j.tenant_id=e.tenant_id and j.entity_id=e.id and j.entity_type='inbound_event' and j.stage=p_job_stage
    where e.tenant_id=p_tenant_id and e.idempotency_key=trim(p_idempotency_key);
    if v_event_id is null then
      raise exception 'EVENT_IDEMPOTENCY_CONFLICT' using errcode = '23505';
    end if;
    return query select v_event_id,v_attachment_id,v_job_id,true;
    return;
  end if;

  insert into public.inbound_attachments(
    tenant_id,inbound_event_id,provider_attachment_id,original_filename,
    declared_media_type,declared_size_bytes,status
  ) values (
    p_tenant_id,v_event_id,nullif(p_attachment->>'provider_attachment_id',''),v_filename,
    nullif(p_attachment->>'declared_media_type',''),v_size,'registered'
  ) returning id into v_attachment_id;

  insert into public.jobs(
    tenant_id,entity_type,entity_id,stage,input_version,config_version,
    idempotency_key,status,attempts,max_attempts,available_at
  ) values (
    p_tenant_id,'inbound_event',v_event_id,p_job_stage,1,v_config_version,
    'inbound_event:'||v_event_id::text||':'||p_job_stage||':i1:c'||v_config_version::text,
    'queued',0,8,now()
  ) on conflict (tenant_id,idempotency_key) do update
    set updated_at = excluded.updated_at
  returning id into v_job_id;

  return query select v_event_id,v_attachment_id,v_job_id,false;
end;
$$;

create or replace function public.claim_processing_jobs(
  p_worker_id text,
  p_limit integer default 5,
  p_lease_seconds integer default 90
)
returns setof public.jobs
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if length(trim(coalesce(p_worker_id,''))) < 3 then
    raise exception 'INVALID_WORKER_ID' using errcode = '22023';
  end if;
  if p_limit < 1 or p_limit > 25 or p_lease_seconds < 15 or p_lease_seconds > 900 then
    raise exception 'INVALID_CLAIM_LIMIT_OR_LEASE' using errcode = '22023';
  end if;

  update public.jobs j set
    status='dead_letter', lease_owner=null, lease_expires_at=null,
    last_error_code=coalesce(j.last_error_code,'LEASE_EXPIRED_MAX_ATTEMPTS'),
    updated_at=now()
  where j.status='leased' and j.lease_expires_at <= now() and j.attempts >= j.max_attempts;

  return query
  with candidates as (
    select j.id
    from public.jobs j
    where j.attempts < j.max_attempts
      and ((j.status in ('queued','retry_wait') and j.available_at <= now())
        or (j.status='leased' and j.lease_expires_at <= now()))
    order by j.available_at,j.created_at
    for update skip locked
    limit p_limit
  )
  update public.jobs j set
    status='leased', attempts=j.attempts+1, lease_owner=trim(p_worker_id),
    lease_expires_at=now()+make_interval(secs=>p_lease_seconds),
    heartbeat_at=now(), updated_at=now()
  from candidates c where j.id=c.id
  returning j.*;
end;
$$;

revoke all on function public.register_inbound_intake(uuid,uuid,text,text,text,text,jsonb,text,jsonb,text) from public, anon, authenticated;
revoke all on function public.claim_processing_jobs(text,integer,integer) from public, anon, authenticated;
grant execute on function public.register_inbound_intake(uuid,uuid,text,text,text,text,jsonb,text,jsonb,text) to service_role;
grant execute on function public.claim_processing_jobs(text,integer,integer) to service_role;
