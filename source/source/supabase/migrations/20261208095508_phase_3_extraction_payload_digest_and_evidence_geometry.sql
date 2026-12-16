alter table public.document_processing_runs
  add column if not exists extraction_payload_sha256 text;

alter table public.document_processing_runs
  add constraint document_processing_runs_extraction_payload_sha256_format
  check (extraction_payload_sha256 is null or extraction_payload_sha256 ~ '^[a-f0-9]{64}$');

create or replace function public.persist_document_extracted_fields(
  p_tenant_id uuid, p_run_id uuid, p_schema_version text, p_extraction_engine text,
  p_extraction_engine_version text, p_fields jsonb, p_evidence jsonb
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, extensions
as $function$
declare
  v_run public.document_processing_runs%rowtype;
  v_field jsonb; v_evidence jsonb; v_field_id uuid;
  v_existing_fields integer; v_existing_evidence integer;
  v_inserted_fields integer := 0; v_inserted_evidence integer := 0;
  v_payload_sha256 text; v_box jsonb;
  v_x1 numeric; v_y1 numeric; v_x2 numeric; v_y2 numeric;
begin
  if p_tenant_id is null or p_run_id is null or p_fields is null or p_evidence is null
     or p_schema_version is null or p_schema_version !~ '^[a-z0-9][a-z0-9._-]{1,63}$'
     or p_extraction_engine is null or p_extraction_engine !~ '^[a-z0-9][a-z0-9._-]{1,63}$'
     or p_extraction_engine_version is null or length(p_extraction_engine_version) > 80
     or jsonb_typeof(p_fields) <> 'array' or jsonb_array_length(p_fields) < 1 or jsonb_array_length(p_fields) > 100
     or jsonb_typeof(p_evidence) <> 'array' or jsonb_array_length(p_evidence) > 1000 then
    raise exception 'INVALID_FIELD_EXTRACTION_PAYLOAD' using errcode = '22023';
  end if;

  -- JSONB canonicalizes object keys; array order remains significant.
  v_payload_sha256 := encode(extensions.digest(convert_to(p_fields::text || E'\n' || p_evidence::text, 'UTF8'), 'sha256'), 'hex');

  select * into v_run from public.document_processing_runs
   where id = p_run_id and tenant_id = p_tenant_id for update;
  if not found or v_run.status <> 'running' then
    raise exception 'PROCESSING_RUN_NOT_RUNNING' using errcode = '55000';
  end if;

  select count(*) into v_existing_fields from public.extracted_fields
   where tenant_id = p_tenant_id and processing_run_id = p_run_id;
  select count(*) into v_existing_evidence from public.field_evidence e
   join public.extracted_fields f on f.tenant_id = e.tenant_id and f.id = e.extracted_field_id
   where f.tenant_id = p_tenant_id and f.processing_run_id = p_run_id;

  if v_existing_fields > 0 then
    if v_run.schema_version = p_schema_version
       and v_run.extraction_engine = p_extraction_engine
       and v_run.extraction_engine_version = p_extraction_engine_version
       and v_run.extraction_payload_sha256 = v_payload_sha256
       and v_existing_fields = jsonb_array_length(p_fields)
       and v_existing_evidence = jsonb_array_length(p_evidence) then
      return jsonb_build_object('persisted', true, 'idempotent_replay', true,
        'field_count', v_existing_fields, 'evidence_count', v_existing_evidence);
    end if;
    raise exception 'FIELD_EXTRACTION_ALREADY_EXISTS_WITH_DIFFERENT_PAYLOAD' using errcode = '23505';
  end if;

  for v_field in select value from jsonb_array_elements(p_fields) loop
    if jsonb_typeof(v_field) <> 'object'
       or coalesce(v_field->>'field_name','') !~ '^[a-z][a-z0-9_.]{0,127}$'
       or coalesce((v_field->>'candidate_index')::integer, 0) < 1
       or coalesce(v_field->>'field_state','') not in ('present','missing','unreadable','ambiguous','not_present_in_source','not_applicable')
       or coalesce(v_field->>'confidence_status','') not in ('high','medium','low','uncalibrated')
       or coalesce(v_field->>'validation_status','') not in ('pass','warning','blocker','not_evaluated')
       or coalesce(v_field->>'conflict_status','') not in ('none','possible','confirmed','resolved')
       or coalesce(v_field->>'risk_level','') not in ('normal','high','critical')
       or jsonb_typeof(coalesce(v_field->'reason_codes','[]'::jsonb)) <> 'array' then
      raise exception 'INVALID_EXTRACTED_FIELD_RECORD' using errcode = '22023';
    end if;
    if v_field->>'confidence_status' = 'uncalibrated'
       and (v_field->'extraction_confidence' is not null and v_field->'extraction_confidence' <> 'null'::jsonb) then
      raise exception 'UNCALIBRATED_FIELD_MUST_NOT_HAVE_CONFIDENCE_SCORE' using errcode = '22023';
    end if;
    if (v_field->>'field_state' = 'present') <> (v_field->'value_json' is not null and v_field->'value_json' <> 'null'::jsonb) then
      raise exception 'EXTRACTED_FIELD_VALUE_STATE_MISMATCH' using errcode = '22023';
    end if;
    if v_field->>'ocr_confidence' is not null and v_field->>'ocr_confidence' <> '' then
      if jsonb_typeof(v_field->'ocr_confidence') <> 'number'
         or (v_field->>'ocr_confidence')::numeric < 0 or (v_field->>'ocr_confidence')::numeric > 1 then
        raise exception 'INVALID_OCR_CONFIDENCE' using errcode = '22023';
      end if;
    end if;
    if v_field->>'extraction_confidence' is not null and v_field->>'extraction_confidence' <> '' then
      if jsonb_typeof(v_field->'extraction_confidence') <> 'number'
         or (v_field->>'extraction_confidence')::numeric < 0 or (v_field->>'extraction_confidence')::numeric > 1
         or v_field->>'confidence_status' = 'uncalibrated' then
        raise exception 'INVALID_EXTRACTION_CONFIDENCE' using errcode = '22023';
      end if;
    end if;
    insert into public.extracted_fields (
      tenant_id, processing_run_id, field_name, candidate_index, value_json, field_state,
      ocr_confidence, extraction_confidence, confidence_status, calibration_version,
      reason_codes, validation_status, conflict_status, risk_level, review_required
    ) values (
      p_tenant_id, p_run_id, v_field->>'field_name', (v_field->>'candidate_index')::integer,
      case when v_field->'value_json' is null or v_field->'value_json' = 'null'::jsonb then null else v_field->'value_json' end,
      v_field->>'field_state', nullif(v_field->>'ocr_confidence','')::numeric,
      nullif(v_field->>'extraction_confidence','')::numeric, v_field->>'confidence_status',
      nullif(v_field->>'calibration_version',''),
      array(select jsonb_array_elements_text(coalesce(v_field->'reason_codes','[]'::jsonb))),
      v_field->>'validation_status', v_field->>'conflict_status', v_field->>'risk_level',
      coalesce((v_field->>'review_required')::boolean, true)
    );
    v_inserted_fields := v_inserted_fields + 1;
  end loop;

  for v_evidence in select value from jsonb_array_elements(p_evidence) loop
    select id into v_field_id from public.extracted_fields
     where tenant_id = p_tenant_id and processing_run_id = p_run_id
       and field_name = v_evidence->>'field_name'
       and candidate_index = coalesce((v_evidence->>'candidate_index')::integer, 1);
    if v_field_id is null or length(trim(coalesce(v_evidence->>'source_text',''))) = 0
       or length(v_evidence->>'source_text') > 4000
       or coalesce((v_evidence->>'page_number')::integer, 0) < 1 then
      raise exception 'INVALID_FIELD_EVIDENCE_RECORD' using errcode = '22023';
    end if;
    v_box := v_evidence->'bounding_box';
    if v_box is not null and v_box <> 'null'::jsonb then
      if jsonb_typeof(v_box) <> 'array' or jsonb_array_length(v_box) <> 4
         or exists (select 1 from jsonb_array_elements(v_box) c(value) where jsonb_typeof(c.value) <> 'number') then
        raise exception 'INVALID_FIELD_EVIDENCE_BOUNDING_BOX' using errcode = '22023';
      end if;
      v_x1 := (v_box->>0)::numeric; v_y1 := (v_box->>1)::numeric;
      v_x2 := (v_box->>2)::numeric; v_y2 := (v_box->>3)::numeric;
      if v_x1 < 0 or v_y1 < 0 or v_x2 > 1 or v_y2 > 1 or v_x1 > v_x2 or v_y1 > v_y2 then
        raise exception 'INVALID_FIELD_EVIDENCE_BOUNDING_BOX' using errcode = '22023';
      end if;
    end if;
    insert into public.field_evidence (
      tenant_id, extracted_field_id, page_number, source_text, bounding_box, table_reference, evidence_kind
    ) values (
      p_tenant_id, v_field_id, (v_evidence->>'page_number')::integer, v_evidence->>'source_text',
      case when v_box is null or v_box = 'null'::jsonb then null else v_box end,
      nullif(v_evidence->>'table_reference',''), coalesce(v_evidence->>'evidence_kind','digital_pdf_text')
    );
    v_inserted_evidence := v_inserted_evidence + 1;
  end loop;

  update public.document_processing_runs
     set schema_version = p_schema_version, extraction_engine = p_extraction_engine,
         extraction_engine_version = p_extraction_engine_version, extraction_payload_sha256 = v_payload_sha256
   where id = p_run_id and tenant_id = p_tenant_id;

  insert into public.audit_events (tenant_id, actor_kind, action, object_type, object_id, metadata)
  values (p_tenant_id, 'system', 'document.fields_extracted', 'document_processing_run', p_run_id,
    jsonb_build_object('schema_version', p_schema_version, 'extraction_engine', p_extraction_engine,
      'extraction_engine_version', p_extraction_engine_version, 'field_count', v_inserted_fields,
      'evidence_count', v_inserted_evidence, 'confidence_calibrated', false,
      'payload_sha256', v_payload_sha256));

  return jsonb_build_object('persisted', true, 'idempotent_replay', false,
    'field_count', v_inserted_fields, 'evidence_count', v_inserted_evidence);
end;
$function$;

revoke all on function public.persist_document_extracted_fields(uuid, uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.persist_document_extracted_fields(uuid, uuid, text, text, text, jsonb, jsonb) to service_role;
