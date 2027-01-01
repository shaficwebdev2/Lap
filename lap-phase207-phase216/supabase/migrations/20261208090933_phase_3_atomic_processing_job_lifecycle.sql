create or replace function public.finalize_document_processing_job(
  p_tenant_id uuid, p_run_id uuid, p_job_id uuid, p_worker_id text,
  p_document_type text, p_raw_text_sha256 text, p_status text,
  p_error_code text default null, p_ocr_engine text default null, p_ocr_engine_version text default null
)
returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_document_id uuid; v_job_id uuid;
begin
  if p_tenant_id is null or p_run_id is null or p_job_id is null
     or length(trim(coalesce(p_worker_id,''))) < 3
     or p_document_type is null or length(trim(p_document_type)) < 2
     or p_status is null or p_status not in ('succeeded','needs_review')
     or (p_raw_text_sha256 is not null and p_raw_text_sha256 !~ '^[a-f0-9]{64}$')
     or (p_error_code is not null and p_error_code !~ '^[A-Z0-9_]{3,80}$') then
    raise exception 'INVALID_DOCUMENT_PROCESSING_COMPLETION' using errcode='22023';
  end if;
  select r.document_id into v_document_id from public.document_processing_runs r
   where r.id=p_run_id and r.tenant_id=p_tenant_id and r.status='running' for update;
  if v_document_id is null then return false; end if;
  update public.jobs j set status='succeeded',lease_owner=null,lease_expires_at=null,updated_at=now()
   where j.id=p_job_id and j.tenant_id=p_tenant_id and j.entity_type='document_processing_run'
     and j.entity_id=p_run_id and j.stage='document_processing' and j.status='leased'
     and j.lease_owner=trim(p_worker_id) and j.lease_expires_at>now()
  returning j.id into v_job_id;
  if v_job_id is null then return false; end if;
  update public.document_processing_runs r set status=p_status,classification=p_document_type,
    classification_confidence=null,classification_calibrated=false,raw_text_sha256=p_raw_text_sha256,
    ocr_engine=p_ocr_engine,ocr_engine_version=p_ocr_engine_version,error_code=p_error_code,completed_at=now()
   where r.id=p_run_id and r.tenant_id=p_tenant_id and r.status='running';
  update public.documents d set document_type=p_document_type where d.id=v_document_id and d.tenant_id=p_tenant_id;
  if not found then raise exception 'DOCUMENT_CLASSIFICATION_TARGET_NOT_FOUND' using errcode='P0002'; end if;
  return true;
end;
$function$;

create or replace function public.fail_document_processing_job(
  p_tenant_id uuid, p_run_id uuid, p_job_id uuid, p_worker_id text,
  p_error_code text, p_retry_delay_seconds integer default 30
)
returns text
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_attempts integer; v_max_attempts integer; v_status text;
begin
  if p_tenant_id is null or p_run_id is null or p_job_id is null
     or length(trim(coalesce(p_worker_id,''))) < 3
     or p_error_code is null or p_error_code !~ '^[A-Z0-9_]{3,80}$'
     or p_retry_delay_seconds is null or p_retry_delay_seconds < 1 or p_retry_delay_seconds > 900 then
    raise exception 'INVALID_DOCUMENT_PROCESSING_FAILURE' using errcode='22023';
  end if;
  select j.attempts,j.max_attempts into v_attempts,v_max_attempts from public.jobs j
   where j.id=p_job_id and j.tenant_id=p_tenant_id and j.entity_type='document_processing_run'
     and j.entity_id=p_run_id and j.stage='document_processing' and j.status='leased'
     and j.lease_owner=trim(p_worker_id) and j.lease_expires_at>now() for update;
  if not found then return 'lease_lost'; end if;
  v_status := case when v_attempts >= v_max_attempts then 'dead_letter' else 'retry_wait' end;
  update public.jobs set status=v_status,available_at=case when v_status='retry_wait'
      then now()+make_interval(secs=>p_retry_delay_seconds) else now() end,
    lease_owner=null,lease_expires_at=null,last_error_code=p_error_code,updated_at=now()
   where id=p_job_id and tenant_id=p_tenant_id;
  update public.document_processing_runs set status=case when v_status='dead_letter' then 'failed' else 'queued' end,
    error_code=case when v_status='dead_letter' then p_error_code else null end,
    completed_at=case when v_status='dead_letter' then now() else null end
   where id=p_run_id and tenant_id=p_tenant_id and status in ('queued','running');
  return v_status;
end;
$function$;
revoke all on function public.finalize_document_processing_job(uuid,uuid,uuid,text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.finalize_document_processing_job(uuid,uuid,uuid,text,text,text,text,text,text,text) to service_role;
revoke all on function public.fail_document_processing_job(uuid,uuid,uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.fail_document_processing_job(uuid,uuid,uuid,text,text,integer) to service_role;
