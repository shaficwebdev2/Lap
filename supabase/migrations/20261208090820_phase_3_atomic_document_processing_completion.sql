create or replace function public.complete_document_processing_run(
  p_tenant_id uuid, p_run_id uuid, p_document_type text, p_raw_text_sha256 text,
  p_status text, p_error_code text default null, p_ocr_engine text default null,
  p_ocr_engine_version text default null
)
returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_document_id uuid;
begin
  if p_tenant_id is null or p_run_id is null
     or p_document_type is null or length(trim(p_document_type)) < 2
     or p_status not in ('succeeded', 'needs_review')
     or (p_raw_text_sha256 is not null and p_raw_text_sha256 !~ '^[a-f0-9]{64}$')
     or (p_error_code is not null and p_error_code !~ '^[A-Z0-9_]{3,80}$') then
    raise exception 'INVALID_DOCUMENT_PROCESSING_COMPLETION' using errcode = '22023';
  end if;
  update public.document_processing_runs r
     set status = p_status, classification = p_document_type,
         classification_confidence = null, classification_calibrated = false,
         raw_text_sha256 = p_raw_text_sha256, ocr_engine = p_ocr_engine,
         ocr_engine_version = p_ocr_engine_version, error_code = p_error_code,
         completed_at = now()
   where r.id = p_run_id and r.tenant_id = p_tenant_id and r.status = 'running'
  returning r.document_id into v_document_id;
  if v_document_id is null then return false; end if;
  update public.documents d set document_type = p_document_type
   where d.id = v_document_id and d.tenant_id = p_tenant_id;
  if not found then raise exception 'DOCUMENT_CLASSIFICATION_TARGET_NOT_FOUND' using errcode = 'P0002'; end if;
  return true;
end;
$function$;
revoke all on function public.complete_document_processing_run(uuid, uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.complete_document_processing_run(uuid, uuid, text, text, text, text, text, text) to service_role;
