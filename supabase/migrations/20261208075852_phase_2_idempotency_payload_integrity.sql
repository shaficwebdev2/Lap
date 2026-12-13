-- Retries may only reuse an event when the persisted metadata and attachment
-- descriptors are byte-for-byte equivalent to the original registration.
create or replace function public.register_inbound_intake_v2(
  p_tenant_id uuid, p_integration_id uuid, p_provider text,
  p_provider_event_id text, p_idempotency_key text, p_channel text,
  p_payload_metadata jsonb, p_correlation_id text, p_attachments jsonb,
  p_job_stage text default 'attachment_ingest'
)
returns table(inbound_event_id uuid, attachment_ids uuid[], job_id uuid, duplicate boolean)
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare
  v_config_version integer; v_event_id uuid; v_job_id uuid; v_attachment_id uuid;
  v_attachment_index integer; v_attachment_ids uuid[] := array[]::uuid[];
  v_expected_count integer; v_item jsonb; v_filename text; v_size bigint;
  v_existing_metadata jsonb; v_existing_provider_event_id text; v_existing_integration_id uuid;
begin
  if p_tenant_id is null or p_integration_id is null then raise exception 'TENANT_AND_INTEGRATION_REQUIRED' using errcode='22023'; end if;
  if p_channel is null or p_channel not in ('whatsapp','email','manual') then raise exception 'UNSUPPORTED_CHANNEL' using errcode='22023'; end if;
  if length(trim(coalesce(p_provider_event_id,'')))=0 or length(trim(coalesce(p_idempotency_key,'')))=0 then raise exception 'EVENT_AND_IDEMPOTENCY_KEYS_REQUIRED' using errcode='22023'; end if;
  if p_job_stage is distinct from 'attachment_ingest' then raise exception 'UNSUPPORTED_INITIAL_JOB_STAGE' using errcode='22023'; end if;
  if jsonb_typeof(coalesce(p_payload_metadata,'{}'::jsonb)) is distinct from 'object' or p_attachments is null or jsonb_typeof(p_attachments) is distinct from 'array' then raise exception 'INVALID_INTAKE_JSON_ARGUMENTS' using errcode='22023'; end if;
  v_expected_count := jsonb_array_length(p_attachments);
  if v_expected_count < 1 or v_expected_count > 25 then raise exception 'ATTACHMENT_COUNT_OUT_OF_RANGE' using errcode='22023'; end if;
  for v_item in select value from jsonb_array_elements(p_attachments) loop
    if jsonb_typeof(v_item) is distinct from 'object' then raise exception 'INVALID_ATTACHMENT_OBJECT' using errcode='22023'; end if;
    v_filename := nullif(trim(v_item->>'original_filename'),'');
    if v_filename is null or length(v_filename)>240 or position('/' in v_filename)>0 or position(chr(92) in v_filename)>0 then raise exception 'ATTACHMENT_FILENAME_INVALID' using errcode='22023'; end if;
    if coalesce(v_item->>'declared_size_bytes','')<>'' then
      begin v_size := (v_item->>'declared_size_bytes')::bigint;
      exception when others then raise exception 'INVALID_ATTACHMENT_SIZE' using errcode='22023'; end;
      if v_size<0 or v_size>52428800 then raise exception 'INVALID_ATTACHMENT_SIZE' using errcode='22023'; end if;
    end if;
  end loop;
  select i.config_version into v_config_version from public.integrations i
    where i.id=p_integration_id and i.tenant_id=p_tenant_id and i.channel=p_channel
      and i.provider=p_provider and i.status='active' for share;
  if not found then raise exception 'ACTIVE_INTEGRATION_NOT_FOUND' using errcode='23503'; end if;
  insert into public.inbound_events(tenant_id,integration_id,provider,provider_event_id,idempotency_key,channel,received_at,payload_metadata,status,correlation_id)
    values(p_tenant_id,p_integration_id,p_provider,trim(p_provider_event_id),trim(p_idempotency_key),p_channel,now(),coalesce(p_payload_metadata,'{}'::jsonb),'registered',coalesce(nullif(trim(p_correlation_id),''),gen_random_uuid()::text))
    on conflict(tenant_id,idempotency_key) do nothing returning id into v_event_id;
  if v_event_id is null then
    select e.id,e.payload_metadata,e.provider_event_id,e.integration_id,
      coalesce(array_agg(a.id order by a.attachment_index nulls last,a.created_at,a.id) filter(where a.id is not null),array[]::uuid[]),j.id
      into v_event_id,v_existing_metadata,v_existing_provider_event_id,v_existing_integration_id,v_attachment_ids,v_job_id
      from public.inbound_events e
      left join public.inbound_attachments a on a.tenant_id=e.tenant_id and a.inbound_event_id=e.id
      left join public.jobs j on j.tenant_id=e.tenant_id and j.entity_id=e.id and j.entity_type='inbound_event' and j.stage=p_job_stage
      where e.tenant_id=p_tenant_id and e.idempotency_key=trim(p_idempotency_key)
      group by e.id,j.id;
    if v_event_id is null then raise exception 'EVENT_IDEMPOTENCY_CONFLICT' using errcode='23505'; end if;
    if v_existing_metadata is distinct from coalesce(p_payload_metadata,'{}'::jsonb)
      or v_existing_provider_event_id is distinct from trim(p_provider_event_id)
      or v_existing_integration_id is distinct from p_integration_id
      or cardinality(v_attachment_ids)<>v_expected_count or v_job_id is null then
      raise exception 'IDEMPOTENT_EVENT_PAYLOAD_MISMATCH' using errcode='23505';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_attachments) with ordinality incoming(value,ordinality)
      left join public.inbound_attachments a
        on a.tenant_id=p_tenant_id and a.inbound_event_id=v_event_id and a.attachment_index=(incoming.ordinality-1)::integer
      where a.id is null
        or a.original_filename is distinct from trim(incoming.value->>'original_filename')
        or a.provider_attachment_id is distinct from nullif(incoming.value->>'provider_attachment_id','')
        or a.declared_media_type is distinct from nullif(incoming.value->>'declared_media_type','')
        or a.declared_size_bytes is distinct from nullif(incoming.value->>'declared_size_bytes','')::bigint
    ) then raise exception 'IDEMPOTENT_EVENT_ATTACHMENT_MISMATCH' using errcode='23505'; end if;
    return query select v_event_id,v_attachment_ids,v_job_id,true; return;
  end if;
  for v_item,v_attachment_index in
    select value,(ordinality-1)::integer from jsonb_array_elements(p_attachments) with ordinality
  loop
    v_filename := trim(v_item->>'original_filename');
    v_size := nullif(v_item->>'declared_size_bytes','')::bigint;
    insert into public.inbound_attachments(tenant_id,inbound_event_id,provider_attachment_id,original_filename,declared_media_type,declared_size_bytes,status,attachment_index)
      values(p_tenant_id,v_event_id,nullif(v_item->>'provider_attachment_id',''),v_filename,nullif(v_item->>'declared_media_type',''),v_size,'registered',v_attachment_index)
      returning id into v_attachment_id;
    v_attachment_ids := array_append(v_attachment_ids,v_attachment_id);
  end loop;
  insert into public.jobs(tenant_id,entity_type,entity_id,stage,input_version,config_version,idempotency_key,status,attempts,max_attempts,available_at)
    values(p_tenant_id,'inbound_event',v_event_id,p_job_stage,1,v_config_version,'inbound_event:'||v_event_id::text||':'||p_job_stage||':i1:c'||v_config_version::text,'queued',0,8,now())
    on conflict(tenant_id,idempotency_key) do update set updated_at=excluded.updated_at returning id into v_job_id;
  return query select v_event_id,v_attachment_ids,v_job_id,false;
end;
$function$;
revoke all on function public.register_inbound_intake_v2(uuid,uuid,text,text,text,text,jsonb,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.register_inbound_intake_v2(uuid,uuid,text,text,text,text,jsonb,text,jsonb,text) to service_role;
