import { buildFieldProvenance } from '../core/field-provenance.mjs';
import { scoreExtractionQuality, applyConfidenceCalibration } from '../core/extraction-quality.mjs';
import { createHash } from 'node:crypto';

export async function claimDocumentProcessingJobs(client, { workerId, limit = 2, leaseSeconds = 120 }) {
  const { data, error } = await client.rpc('claim_document_processing_jobs', {
    p_worker_id: workerId, p_limit: limit, p_lease_seconds: leaseSeconds,
  });
  if (error) throw new Error(`DOCUMENT_PROCESSING_CLAIM_FAILED:${error.code ?? 'UNKNOWN'}`);
  return data ?? [];
}

export async function readProcessingInput(client, job) {
  if (job.entity_type !== 'document_processing_run' || job.stage !== 'document_processing') throw new Error('DOCUMENT_PROCESSING_JOB_SHAPE_INVALID');
  const { data: run, error: runError } = await client.from('document_processing_runs')
    .select('id,tenant_id,document_id,document_version_id,run_number,status')
    .eq('id', job.entity_id).eq('tenant_id', job.tenant_id).single();
  if (runError || !run || run.status !== 'queued') throw new Error('PROCESSING_RUN_NOT_QUEUED');
  const { data: version, error: versionError } = await client.from('document_versions')
    .select('id,tenant_id,document_id,version_number,storage_bucket,storage_object_key,sha256_hex,byte_size,detected_media_type,immutable')
    .eq('id', run.document_version_id).eq('tenant_id', run.tenant_id).eq('document_id', run.document_id).single();
  if (versionError || !version || !version.immutable) throw new Error('IMMUTABLE_DOCUMENT_VERSION_NOT_FOUND');
  const { data: document, error: documentError } = await client.from('documents')
    .select('id,tenant_id,document_type,current_version')
    .eq('id', run.document_id).eq('tenant_id', run.tenant_id).single();
  if (documentError || !document || document.current_version !== version.version_number) throw new Error('DOCUMENT_VERSION_MISMATCH');
  return { run, version, document };
}

export async function downloadAndVerifyOriginal(client, version) {
  const { data, error } = await client.storage.from(version.storage_bucket).download(version.storage_object_key);
  if (error || !data) throw new Error('ORIGINAL_DOCUMENT_DOWNLOAD_FAILED');
  const bytes = Buffer.from(await data.arrayBuffer());
  if (bytes.length !== Number(version.byte_size)) throw new Error('ORIGINAL_DOCUMENT_SIZE_MISMATCH');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== version.sha256_hex) throw new Error('ORIGINAL_DOCUMENT_HASH_MISMATCH');
  return { bytes, sha256 };
}

export async function startProcessingRun(client, run) {
  const { data, error } = await client.from('document_processing_runs').update({ status: 'running', started_at: new Date().toISOString(), error_code: null })
    .eq('id', run.id).eq('tenant_id', run.tenant_id).eq('status', 'queued').select('id').maybeSingle();
  if (error) throw new Error(`PROCESSING_RUN_START_FAILED:${error.code ?? 'UNKNOWN'}`);
  if (!data?.id) throw new Error('PROCESSING_RUN_STATE_CONFLICT');
}

export async function finishProcessingRun(client, { run, jobId, workerId, documentType, rawTextSha256, status, errorCode = null, ocrEngine = null, ocrEngineVersion = null }) {
  const { data, error } = await client.rpc('finalize_document_processing_job', {
    p_tenant_id: run.tenant_id, p_run_id: run.id, p_job_id: jobId, p_worker_id: workerId,
    p_document_type: documentType, p_raw_text_sha256: rawTextSha256, p_status: status,
    p_error_code: errorCode, p_ocr_engine: ocrEngine, p_ocr_engine_version: ocrEngineVersion,
  });
  if (error || data !== true) throw new Error(`PROCESSING_RUN_FINISH_FAILED:${error?.code ?? 'LEASE_OR_STATE_CONFLICT'}`);
}

export async function failDocumentProcessingJob(client, { run, jobId, workerId, errorCode, retryDelaySeconds = 30 }) {
  const { data, error } = await client.rpc('fail_document_processing_job', {
    p_tenant_id: run.tenant_id, p_run_id: run.id, p_job_id: jobId,
    p_worker_id: workerId, p_error_code: errorCode, p_retry_delay_seconds: retryDelaySeconds,
  });
  if (error) throw new Error(`PROCESSING_JOB_FAILURE_FAILED:${error.code ?? 'UNKNOWN'}`);
  if (!['retry_wait', 'dead_letter'].includes(data)) throw new Error('JOB_LEASE_LOST_DURING_FAILURE_HANDLING');
  return data;
}

/** Persists extraction candidates and their source evidence atomically and idempotently. */
export async function persistExtractedFields(client, { run, extraction, extractionEngine = 'deterministic_rules', extractionEngineVersion = '1', persistProvenance = false }) {
  if (!run?.id || !run?.tenant_id || !Array.isArray(extraction?.fields) || extraction.fields.length === 0 || !Array.isArray(extraction.evidence)) {
    throw new Error('FIELD_EXTRACTION_PAYLOAD_INVALID');
  }
  const { data, error } = await client.rpc('persist_document_extracted_fields', {
    p_tenant_id: run.tenant_id,
    p_run_id: run.id,
    p_schema_version: extraction.schemaVersion,
    p_extraction_engine: extractionEngine,
    p_extraction_engine_version: extractionEngineVersion,
    p_fields: extraction.fields,
    p_evidence: extraction.evidence,
  });
  if (error || !data?.persisted) throw new Error(`FIELD_EXTRACTION_PERSIST_FAILED:${error?.code ?? data?.reason ?? 'UNKNOWN'}`);
  if (persistProvenance) {
    const { data: fields, error: fieldsError } = await client.from('extracted_fields')
      .select('id,field_name,candidate_index,ocr_confidence,extraction_confidence,confidence_status,calibration_version,validation_status,conflict_status,risk_level,review_required').eq('tenant_id',run.tenant_id).eq('processing_run_id',run.id).limit(5000);
    if (fieldsError) throw new Error('FIELD_PROVENANCE_FIELDS_LOAD_FAILED');
    const ids=(fields??[]).map(x=>x.id);let evidence=[];
    if(ids.length){const result=await client.from('field_evidence').select('id,extracted_field_id,page_number,source_text,bounding_box').eq('tenant_id',run.tenant_id).in('extracted_field_id',ids).order('page_number',{ascending:true}).limit(20000);if(result.error)throw new Error('FIELD_PROVENANCE_EVIDENCE_LOAD_FAILED');evidence=result.data??[];}
    const documentType=String(run.classification??extraction.documentType??'unknown').toLowerCase();
    const calibrationResult=await client.from('extraction_calibration_evaluations').select('field_name,calibration_version,calibration_bins,sample_size,evaluated_at').eq('tenant_id',run.tenant_id).eq('document_type',documentType).eq('held_out',false).order('evaluated_at',{ascending:false}).limit(500);
    if(calibrationResult.error)throw new Error('FIELD_CALIBRATION_LOOKUP_FAILED');
    const calibrations=calibrationResult.data??[];
    const qualityRows=(fields??[]).map(field=>{const ev=evidence.filter(x=>x.extracted_field_id===field.id);const candidates=calibrations.filter(c=>c.field_name===field.field_name);const calibration=candidates.find(c=>field.calibration_version&&c.calibration_version===field.calibration_version)??candidates[0]??null;const applied=calibration?applyConfidenceCalibration(field.extraction_confidence,calibration.calibration_bins):{calibratedConfidence:null,calibrationApplied:false,reason:'NO_CALIBRATION_DATASET'};const calibrationVersion=applied.calibrationApplied?calibration.calibration_version:null;const confidenceStatus=applied.calibrationApplied?(applied.calibratedConfidence>=0.95?'high':applied.calibratedConfidence>=0.8?'medium':'low'):'uncalibrated';const quality=scoreExtractionQuality({ocrConfidence:field.ocr_confidence??null,fieldConfidence:applied.calibratedConfidence,evidenceCount:ev.length,validationStatus:field.validation_status??'unknown',conflictStatus:field.conflict_status??'none',criticality:field.risk_level??'normal',humanConfirmed:false,calibrationVersion});return {field_id:field.id,quality_score:quality.score,quality_reasons:[...quality.reasons,...(applied.calibrationApplied?[]:[applied.reason])],review_required:field.review_required||quality.reviewRequired,calibrated_confidence:applied.calibratedConfidence,calibration_version:calibrationVersion,confidence_status:confidenceStatus};});
    if(qualityRows.length){const qualityResult=await client.rpc('persist_field_quality_scores',{p_tenant_id:run.tenant_id,p_processing_run_id:run.id,p_scores:qualityRows});if(qualityResult.error||qualityResult.data!==qualityRows.length)throw new Error('FIELD_QUALITY_SCORE_PERSIST_FAILED');}
    const rows=(fields??[]).map(field=>{const ev=evidence.filter(x=>x.extracted_field_id===field.id);const first=ev[0]??null;const record=buildFieldProvenance({tenantId:run.tenant_id,documentId:run.document_id,documentVersionId:run.document_version_id,processingRunId:run.id,fieldName:field.field_name,candidateIndex:field.candidate_index,sourcePage:first?.page_number??null,sourceText:first?.source_text??null,boundingBox:first?.bounding_box??null,engine:extractionEngine,engineVersion:extractionEngineVersion,profileVersion:extraction.schemaVersion,evidenceIds:ev.map(x=>x.id)});return {tenant_id:run.tenant_id,extracted_field_id:field.id,document_id:record.documentId,document_version_id:record.documentVersionId,processing_run_id:record.processingRunId,provenance_version:record.version,source_page_number:record.sourcePage,source_text_excerpt:record.sourceText,bounding_box:record.boundingBox,extraction_engine:record.engine,extraction_engine_version:record.engineVersion,profile_version:record.profileVersion,evidence_ids:record.evidenceIds,provenance_hash:record.provenanceHash};});
    if(rows.length){const saved=await client.from('field_provenance_records').upsert(rows,{onConflict:'tenant_id,extracted_field_id',ignoreDuplicates:true});if(saved.error)throw new Error('FIELD_PROVENANCE_PERSIST_FAILED');}
  }
  return data;
}
