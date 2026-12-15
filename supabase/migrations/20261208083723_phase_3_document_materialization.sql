-- Link every successfully stored inbound attachment to the immutable document
-- version and its first processing run/job. This function is idempotent.
create unique index if not exists documents_tenant_source_attachment_uidx
  on public.documents(tenant_id,source_attachment_id)
  where source_attachment_id is not null;

create or replace function public.materialize_documents_for_inbound_event(p_tenant_id uuid,p_event_id uuid)
returns jsonb
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare
  v_event public.inbound_events%rowtype; v_integration_config integer;
  v_attachment public.inbound_attachments%rowtype; v_doc_id uuid; v_version_id uuid;
  v_run_id uuid; v_job_id uuid; v_existing_sha text; v_existing_key text;
  v_existing_bucket text; v_existing_size bigint; v_existing_media_type text;
  v_doc_ids uuid[] := array[]::uuid[]; v_run_ids uuid[] := array[]::uuid[]; v_job_ids uuid[] := array[]::uuid[];
  v_expected integer; v_pending integer; v_job_key text;
begin
  if p_tenant_id is null or p_event_id is null then raise exception 'TENANT_AND_EVENT_REQUIRED' using errcode='22023'; end if;
  select e.* into v_event from public.inbound_events e where e.id=p_event_id and e.tenant_id=p_tenant_id for share;
  if not found then raise exception 'INBOUND_EVENT_NOT_FOUND' using errcode='P0002'; end if;
  select i.config_version into v_integration_config from public.integrations i
    where i.id=v_event.integration_id and i.tenant_id=p_tenant_id and i.status='active';
  if not found then raise exception 'ACTIVE_INTEGRATION_NOT_FOUND' using errcode='23503'; end if;
  select count(*),count(*) filter(where a.status<>'stored' or a.storage_object_key is null or a.sha256_hex is null or a.actual_size_bytes is null or a.detected_media_type is null)
    into v_expected,v_pending from public.inbound_attachments a
    where a.tenant_id=p_tenant_id and a.inbound_event_id=p_event_id;
  if v_expected<1 or v_pending>0 then raise exception 'INBOUND_ATTACHMENTS_NOT_FULLY_STORED' using errcode='23514'; end if;

  for v_attachment in
    select * from public.inbound_attachments a
    where a.tenant_id=p_tenant_id and a.inbound_event_id=p_event_id
    order by a.attachment_index nulls last,a.created_at,a.id
  loop
    v_doc_id := null;
    insert into public.documents(tenant_id,source_attachment_id,document_type,current_version)
      values(p_tenant_id,v_attachment.id,'unknown',1)
      on conflict(tenant_id,source_attachment_id) where source_attachment_id is not null do nothing
      returning id into v_doc_id;
    if v_doc_id is null then
      select d.id into v_doc_id from public.documents d
        where d.tenant_id=p_tenant_id and d.source_attachment_id=v_attachment.id;
    end if;
    if v_doc_id is null then raise exception 'DOCUMENT_MATERIALIZATION_FAILED' using errcode='23505'; end if;

    v_version_id := null;
    insert into public.document_versions(tenant_id,document_id,version_number,storage_bucket,storage_object_key,sha256_hex,byte_size,detected_media_type,immutable)
      values(p_tenant_id,v_doc_id,1,v_attachment.storage_bucket,v_attachment.storage_object_key,v_attachment.sha256_hex,v_attachment.actual_size_bytes,v_attachment.detected_media_type,true)
      on conflict(tenant_id,document_id,version_number) do nothing
      returning id into v_version_id;
    if v_version_id is null then
      select dv.id,dv.sha256_hex,dv.storage_object_key,dv.storage_bucket,dv.byte_size,dv.detected_media_type
        into v_version_id,v_existing_sha,v_existing_key,v_existing_bucket,v_existing_size,v_existing_media_type
        from public.document_versions dv
        where dv.tenant_id=p_tenant_id and dv.document_id=v_doc_id and dv.version_number=1;
      if v_version_id is null or v_existing_sha is distinct from v_attachment.sha256_hex
        or v_existing_key is distinct from v_attachment.storage_object_key
        or v_existing_bucket is distinct from v_attachment.storage_bucket
        or v_existing_size is distinct from v_attachment.actual_size_bytes
        or v_existing_media_type is distinct from v_attachment.detected_media_type then
        raise exception 'IMMUTABLE_DOCUMENT_VERSION_CONFLICT' using errcode='23505';
      end if;
    end if;

    v_run_id := null;
    insert into public.document_processing_runs(tenant_id,document_id,document_version_id,run_number,status,classification,classification_calibrated)
      values(p_tenant_id,v_doc_id,v_version_id,1,'queued','unknown',false)
      on conflict(tenant_id,document_id,run_number) do nothing
      returning id into v_run_id;
    if v_run_id is null then
      select r.id into v_run_id from public.document_processing_runs r
        where r.tenant_id=p_tenant_id and r.document_id=v_doc_id and r.run_number=1;
    end if;
    if v_run_id is null then raise exception 'DOCUMENT_PROCESSING_RUN_MATERIALIZATION_FAILED' using errcode='23505'; end if;

    v_job_key := 'document_processing_run:'||v_run_id::text||':document_processing:i1:c'||v_integration_config::text;
    insert into public.jobs(tenant_id,entity_type,entity_id,stage,input_version,config_version,idempotency_key,status,attempts,max_attempts,available_at)
      values(p_tenant_id,'document_processing_run',v_run_id,'document_processing',1,v_integration_config,v_job_key,'queued',0,8,now())
      on conflict(tenant_id,idempotency_key) do nothing returning id into v_job_id;
    if v_job_id is null then
      select j.id into v_job_id from public.jobs j where j.tenant_id=p_tenant_id and j.idempotency_key=v_job_key;
    end if;
    if v_job_id is null then raise exception 'DOCUMENT_PROCESSING_JOB_MATERIALIZATION_FAILED' using errcode='23505'; end if;

    v_doc_ids := array_append(v_doc_ids,v_doc_id);
    v_run_ids := array_append(v_run_ids,v_run_id);
    v_job_ids := array_append(v_job_ids,v_job_id);
  end loop;
  return jsonb_build_object('document_ids',to_jsonb(v_doc_ids),'processing_run_ids',to_jsonb(v_run_ids),'job_ids',to_jsonb(v_job_ids),'count',cardinality(v_doc_ids));
end;
$function$;
revoke all on function public.materialize_documents_for_inbound_event(uuid,uuid) from public,anon,authenticated;
grant execute on function public.materialize_documents_for_inbound_event(uuid,uuid) to service_role;

-- Manual upload completion now atomically materializes document records and
-- processing jobs before marking the intake job complete.
create or replace function public.complete_manual_upload_intake(p_tenant_id uuid,p_event_id uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_job_id uuid; v_job_status text; v_attachment_count integer; v_pending_count integer;
begin
  if p_tenant_id is null or p_event_id is null then raise exception 'TENANT_AND_EVENT_REQUIRED' using errcode='22023'; end if;
  if not exists(select 1 from public.inbound_events e where e.id=p_event_id and e.tenant_id=p_tenant_id and e.provider='manual') then raise exception 'MANUAL_EVENT_NOT_FOUND' using errcode='P0002'; end if;
  select count(*),count(*) filter(where a.status<>'stored' or a.storage_object_key is null)
    into v_attachment_count,v_pending_count from public.inbound_attachments a
    where a.tenant_id=p_tenant_id and a.inbound_event_id=p_event_id;
  if v_attachment_count<1 or v_pending_count>0 then raise exception 'MANUAL_ATTACHMENTS_NOT_FULLY_STORED' using errcode='23514'; end if;
  perform public.materialize_documents_for_inbound_event(p_tenant_id,p_event_id);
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
