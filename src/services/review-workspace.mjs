import { isUUID } from '../core/validation.mjs';

// The register covers the complete shipment lifecycle, including approved shipments
// and shipments with generated outputs; this is intentionally broader than the work queue.
const QUEUE_STATES = ['received','processing','needs_information','needs_review','ready_for_approval','approved','output_generated','exception'];
const MAX_QUEUE_PAGE_SIZE = 50;
const MAX_QUEUE_OFFSET = 100_000;
const MAX_DOCUMENTS = 100;
const MAX_FIELDS = 1200;
const MAX_EVIDENCE = 2400;

function fail(code) { const error = new Error(code); error.code = code; throw error; }
function assertUUID(value, code='INVALID_IDENTIFIER') { if (!isUUID(value)) fail(code); }
function throwDb(error, code) { if (error) { const e = new Error(code); e.code = code; throw e; } }

export async function authenticateReviewRequest(userClient, accessToken) {
  const { data, error } = await userClient.auth.getUser(accessToken);
  if (error || !data?.user?.id) fail('AUTHENTICATION_FAILED');
  return data.user;
}

export async function listUserTenants(userClient, userId) {
  const { data, error } = await userClient.from('tenant_memberships')
    .select('tenant_id,must_change_password,tenants(id,name,slug,status)')
    .eq('user_id', userId).eq('status','active').limit(100);
  throwDb(error,'TENANT_LIST_FAILED');
  if ((data ?? []).some(row => row.must_change_password === true)) fail('PASSWORD_CHANGE_REQUIRED');
  return (data ?? []).filter(x => x.tenants?.status === 'active').map(x => x.tenants);
}

export async function getTenantPermissions(userClient, { tenantId, userId }) {
  assertUUID(tenantId,'INVALID_TENANT_ID');
  const { data: membership, error: membershipError } = await userClient.from('tenant_memberships')
    .select('id,must_change_password,tenants!inner(status)').eq('tenant_id',tenantId).eq('user_id',userId).eq('status','active').maybeSingle();
  throwDb(membershipError,'TENANT_MEMBERSHIP_LOOKUP_FAILED');
  if (!membership?.id) fail('TENANT_ACCESS_DENIED');
  if (membership.must_change_password === true) fail('PASSWORD_CHANGE_REQUIRED');
  if (membership.tenants && membership.tenants.status !== 'active') fail('TENANT_SUSPENDED');
  const { data: roleLinks, error: roleError } = await userClient.from('membership_roles')
    .select('role_id').eq('tenant_id',tenantId).eq('membership_id',membership.id).limit(20);
  throwDb(roleError,'TENANT_ROLE_LOOKUP_FAILED');
  const roleIds=[...new Set((roleLinks??[]).map(x=>x.role_id).filter(Boolean))];
  if (!roleIds.length) return [];
  const { data: grants, error: grantError } = await userClient.from('role_permissions')
    .select('permission_code').in('role_id',roleIds).limit(200);
  throwDb(grantError,'TENANT_PERMISSION_LOOKUP_FAILED');
  return [...new Set((grants??[]).map(x=>x.permission_code).filter(Boolean))].sort();
}

export async function requireTenantPermission(userClient, { tenantId, userId, permission }) {
  assertUUID(tenantId,'INVALID_TENANT_ID');
  const { data: membership, error: membershipError } = await userClient.from('tenant_memberships')
    .select('id,must_change_password,tenants!inner(status)').eq('tenant_id',tenantId).eq('user_id',userId).eq('status','active').maybeSingle();
  throwDb(membershipError,'TENANT_MEMBERSHIP_LOOKUP_FAILED');
  if (!membership?.id) fail('TENANT_ACCESS_DENIED');
  if (membership.must_change_password === true) fail('PASSWORD_CHANGE_REQUIRED');
  if (membership.tenants && membership.tenants.status !== 'active') fail('TENANT_SUSPENDED');
  const { data: roleLinks, error: roleError } = await userClient.from('membership_roles')
    .select('role_id').eq('tenant_id',tenantId).eq('membership_id',membership.id).limit(20);
  throwDb(roleError,'TENANT_ROLE_LOOKUP_FAILED');
  const roleIds = [...new Set((roleLinks ?? []).map(x => x.role_id).filter(Boolean))];
  if (!roleIds.length) fail('PERMISSION_DENIED');
  const { data: grants, error: grantError } = await userClient.from('role_permissions')
    .select('permission_code').in('role_id',roleIds).eq('permission_code',permission).limit(1);
  throwDb(grantError,'TENANT_PERMISSION_LOOKUP_FAILED');
  if (!grants?.length) fail('PERMISSION_DENIED');
  return true;
}

export async function getReviewQueue(userClient, { tenantId, page=1, pageSize=MAX_QUEUE_PAGE_SIZE, state=null, search='' }) {
  assertUUID(tenantId,'INVALID_TENANT_ID');
  if (!Number.isSafeInteger(page) || page < 1) fail('INVALID_QUEUE_PAGE');
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > MAX_QUEUE_PAGE_SIZE) fail('INVALID_QUEUE_PAGE_SIZE');
  const offset=(page-1)*pageSize;
  if (!Number.isSafeInteger(offset) || offset > MAX_QUEUE_OFFSET) fail('QUEUE_PAGE_OUT_OF_RANGE');
  if (state !== null && !QUEUE_STATES.includes(state)) fail('INVALID_QUEUE_STATE');
  if (typeof search !== 'string' || search.length > 100) fail('INVALID_QUEUE_SEARCH');

  let query=userClient.from('shipments')
    .select('id,display_reference,state,current_revision,created_at,updated_at',{count:'exact'})
    .eq('tenant_id',tenantId)
    .in('state',state ? [state] : QUEUE_STATES);
  if (search.trim()) {
    // Escape PostgREST pattern metacharacters so user input is treated literally.
    const literal=search.trim().replace(/[\\%_]/g,'\\$&');
    query=query.ilike('display_reference',`%${literal}%`);
  }
  const { data, error, count } = await query
    .order('updated_at',{ascending:false})
    .order('id',{ascending:false})
    .range(offset,offset+pageSize-1);
  throwDb(error,'REVIEW_QUEUE_LOAD_FAILED');
  const total=Number.isSafeInteger(count) && count >= 0 ? count : null;
  return {
    shipments:data ?? [], total_count:total, page, page_size:pageSize,
    total_pages:total===null ? null : Math.ceil(total/pageSize),
    has_previous:page>1,
    has_next:total===null ? (data ?? []).length===pageSize : offset+((data ?? []).length)<total,
  };
}

export async function getShipmentReview(userClient, adminClient, { tenantId, shipmentId, userId }) {
  assertUUID(tenantId,'INVALID_TENANT_ID'); assertUUID(shipmentId,'INVALID_SHIPMENT_ID');
  const { data: shipment, error: shipmentError } = await userClient.from('shipments')
    .select('id,tenant_id,display_reference,state,current_revision,created_at,updated_at')
    .eq('tenant_id',tenantId).eq('id',shipmentId).maybeSingle();
  throwDb(shipmentError,'SHIPMENT_LOAD_FAILED');
  if (!shipment) fail('SHIPMENT_NOT_FOUND');

  const { data: currentRevision, error: revisionError } = await userClient.from('shipment_revisions')
    .select('revision_number,revision_hash,canonical_data,created_at')
    .eq('tenant_id',tenantId).eq('shipment_id',shipmentId).eq('revision_number',shipment.current_revision).maybeSingle();
  throwDb(revisionError,'SHIPMENT_REVISION_LOAD_FAILED');
  if (!currentRevision) fail('CURRENT_SHIPMENT_REVISION_MISSING');
  shipment.current_revision_data = currentRevision;

  const { data: links, error: linksError } = await userClient.from('shipment_documents')
    .select('document_id,relationship,linked_at').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).limit(MAX_DOCUMENTS);
  throwDb(linksError,'SHIPMENT_DOCUMENT_LINKS_LOAD_FAILED');
  const documentIds = [...new Set((links ?? []).map(x => x.document_id))];
  let documents = [], versions = [], runs = [], fields = [], evidence = [];
  if (documentIds.length) {
    const [{ data: docs, error: docsError }, { data: vers, error: versionsError }] = await Promise.all([
      userClient.from('documents').select('id,document_type,current_version,created_at').eq('tenant_id',tenantId).in('id',documentIds).limit(MAX_DOCUMENTS),
      userClient.from('document_versions').select('id,document_id,version_number,storage_bucket,storage_object_key,sha256_hex,byte_size,detected_media_type,created_at').eq('tenant_id',tenantId).in('document_id',documentIds).order('version_number',{ascending:false}).limit(1000),
    ]);
    throwDb(docsError,'SHIPMENT_DOCUMENTS_LOAD_FAILED'); throwDb(versionsError,'DOCUMENT_VERSIONS_LOAD_FAILED');
    documents = docs ?? []; versions = vers ?? [];
    const { data: processingRuns, error: runsError } = await userClient.from('document_processing_runs')
      .select('id,document_id,document_version_id,run_number,status,classification,classification_confidence,classification_calibrated,ocr_engine,ocr_engine_version,extraction_engine,extraction_engine_version,schema_version,created_at,completed_at,error_code')
      .eq('tenant_id',tenantId).in('document_id',documentIds).order('run_number',{ascending:false}).limit(1000);
    throwDb(runsError,'DOCUMENT_PROCESSING_RUNS_LOAD_FAILED'); runs = processingRuns ?? [];
    const runIds = [...new Set(runs.map(x => x.id))];
    if (runIds.length) {
      const { data: extracted, error: fieldsError } = await userClient.from('extracted_fields')
        .select('id,processing_run_id,field_name,candidate_index,value_json,field_state,ocr_confidence,extraction_confidence,confidence_status,calibration_version,reason_codes,validation_status,conflict_status,risk_level,review_required,created_at')
        .eq('tenant_id',tenantId).in('processing_run_id',runIds).order('field_name').limit(MAX_FIELDS);
      throwDb(fieldsError,'EXTRACTED_FIELDS_LOAD_FAILED'); fields = extracted ?? [];
      const fieldIds = fields.map(x => x.id);
      if (fieldIds.length) {
        const { data: ev, error: evidenceError } = await userClient.from('field_evidence')
          .select('id,extracted_field_id,page_number,source_text,bounding_box,table_reference,evidence_kind,created_at')
          .eq('tenant_id',tenantId).in('extracted_field_id',fieldIds).order('page_number',{ascending:true}).limit(MAX_EVIDENCE);
        throwDb(evidenceError,'FIELD_EVIDENCE_LOAD_FAILED'); evidence = ev ?? [];
      }
    }
  }
  const [{ data: conflicts, error: conflictsError }, { data: validationRuns, error: validationRunsError }, { data: decisions, error: decisionsError }] = await Promise.all([
    userClient.from('conflicts').select('id,revision_number,field_name,severity,candidate_values,status,details,created_at').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).order('created_at',{ascending:false}).limit(300),
    userClient.from('validation_runs').select('id,revision_number,ruleset_version,status,revision_hash,profile_id,profile_version,summary,schema_version,created_at').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).order('created_at',{ascending:false}).limit(20),
    userClient.from('shipment_field_decisions').select('id,revision_number,field_name,decision_type,value_json,actor_user_id,reason,source_document_version_id,source_page_number,evidence_excerpt,created_at').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).order('created_at',{ascending:false}).limit(300),
  ]);
  throwDb(conflictsError,'CONFLICTS_LOAD_FAILED'); throwDb(validationRunsError,'VALIDATION_RUNS_LOAD_FAILED');
  throwDb(decisionsError,'FIELD_DECISIONS_LOAD_FAILED');
  const currentValidationRuns = (validationRuns ?? []).filter(x => x.revision_number === shipment.current_revision);
  const validationIds = currentValidationRuns.map(x => x.id);
  let validationIssues = [];
  if (validationIds.length) {
    const { data, error } = await userClient.from('validation_issues').select('id,validation_run_id,code,field_name,severity,message,details,resolved_at')
      .eq('tenant_id',tenantId).in('validation_run_id',validationIds).order('severity').limit(300);
    throwDb(error,'VALIDATION_ISSUES_LOAD_FAILED'); validationIssues = data ?? [];
  }

  const relatedAuditIds = [shipmentId,...(conflicts??[]).map(x=>x.id),...validationIssues.map(x=>x.id)];
  const { data: relatedAudit, error: relatedAuditError } = await userClient.from('audit_events')
    .select('id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata,created_at')
    .eq('tenant_id',tenantId).in('object_id',relatedAuditIds).order('created_at',{ascending:false}).limit(150);
  throwDb(relatedAuditError,'AUDIT_TRAIL_LOAD_FAILED');
  const latestVersionByDoc = new Map();
  for (const version of versions) if (!latestVersionByDoc.has(version.document_id)) latestVersionByDoc.set(version.document_id,version);
  const latestRunByDoc = new Map();
  // Runs are ordered newest-first. Only expose fields from the newest run when
  // that run reached a terminal extraction state. The database constraint uses
  // `succeeded` / `needs_review` (never `completed`). Do not fall back to stale
  // fields from an older run when the newest attempt failed or is still running.
  const latestUsableRunByDoc = new Map();
  for (const run of runs) {
    if (!latestRunByDoc.has(run.document_id)) latestRunByDoc.set(run.document_id,run);
    if (!latestUsableRunByDoc.has(run.document_id) && ['succeeded','needs_review'].includes(run.status)) {
      const newestRun = latestRunByDoc.get(run.document_id);
      if (newestRun?.id === run.id) latestUsableRunByDoc.set(run.document_id,run);
    }
  }
  const canDownload = await requireTenantPermission(userClient,{tenantId,userId,permission:'documents.download'}).then(()=>true).catch(error=>{
    if (error.code === 'PERMISSION_DENIED') return false;
    throw error;
  });
  const documentCards = await Promise.all(documents.map(async doc => {
    const run = latestRunByDoc.get(doc.id) ?? null;
    const usableRun = latestUsableRunByDoc.get(doc.id) ?? null;
    const sourceVersionId = usableRun?.document_version_id ?? run?.document_version_id ?? null;
    const version = versions.find(v=>v.id===sourceVersionId) ?? latestVersionByDoc.get(doc.id) ?? null;
    const link = (links ?? []).find(x => x.document_id===doc.id) ?? null;
    let signedUrl = null;
    if (canDownload && version) {
      const expectedPrefix = `${tenantId}/${doc.id}/v${version.version_number}/${version.sha256_hex}.`;
      const extension = version.storage_object_key.startsWith(expectedPrefix) ? version.storage_object_key.slice(expectedPrefix.length) : '';
      if (version.storage_bucket !== 'shipment-documents' || !/^(pdf|jpe?g|png|tiff?|webp|csv|xml)$/i.test(extension)) {
        fail('STORAGE_OBJECT_TENANT_SCOPE_INVALID');
      }
      const { data, error } = await adminClient.storage.from(version.storage_bucket).createSignedUrl(version.storage_object_key,120);
      if (!error) signedUrl = data?.signedUrl ?? null;
    }
    return { ...doc, relationship:link?.relationship ?? 'supporting', version:version ? {
      id:version.id,version_number:version.version_number,sha256_hex:version.sha256_hex,byte_size:version.byte_size,
      media_type:version.detected_media_type,created_at:version.created_at,signed_url:signedUrl,
    }:null, processing_run:run };
  }));
  const usableRunIds = new Set([...latestUsableRunByDoc.values()].map(x=>x.id));
  const fieldRun = new Map(runs.map(x=>[x.id,x]));
  const fieldsWithContext = fields.filter(f=>usableRunIds.has(f.processing_run_id)).map(f=>({
    ...f, document_id:fieldRun.get(f.processing_run_id)?.document_id ?? null,
    source_document_version_id:fieldRun.get(f.processing_run_id)?.document_version_id ?? null,
    evidence:evidence.filter(e=>e.extracted_field_id===f.id),
  }));
  const truncationWarnings=[];
  if ((links??[]).length===MAX_DOCUMENTS) truncationWarnings.push('DOCUMENT_LINK_LIMIT_REACHED');
  if (versions.length===1000) truncationWarnings.push('DOCUMENT_VERSION_LIMIT_REACHED');
  if (runs.length===1000) truncationWarnings.push('PROCESSING_RUN_LIMIT_REACHED');
  if (fields.length===MAX_FIELDS) truncationWarnings.push('EXTRACTED_FIELD_LIMIT_REACHED');
  if (evidence.length===MAX_EVIDENCE) truncationWarnings.push('FIELD_EVIDENCE_LIMIT_REACHED');
  if ((conflicts??[]).length===300) truncationWarnings.push('CONFLICT_LIMIT_REACHED');
  if ((validationRuns??[]).length===20) truncationWarnings.push('VALIDATION_RUN_LIMIT_REACHED');
  if ((decisions??[]).length===300) truncationWarnings.push('FIELD_DECISION_LIMIT_REACHED');
  if (validationIssues.length===300) truncationWarnings.push('VALIDATION_ISSUE_LIMIT_REACHED');
  if ((relatedAudit??[]).length===150) truncationWarnings.push('AUDIT_EVENT_LIMIT_REACHED');
  return { shipment, documents:documentCards, extracted_fields:fieldsWithContext, conflicts:conflicts??[], validation_runs:validationRuns??[], validation_issues:validationIssues, field_decisions:decisions??[], audit_events:relatedAudit??[], truncation_warnings:truncationWarnings };
}

export async function invokeReviewRpc(adminClient, name, args) {
  const { data, error } = await adminClient.rpc(name,args);
  if (error) {
    const code = error.message?.match(/(?:REVIEW_|RECONCILIATION_|SHIPMENT_|CONFLICT_|VALIDATION_|OPEN_|CURRENT_|UNRESOLVED_|SOURCE_|DECISION_|MISSING_|OVERRIDE_|INVALID_|BLOCKER_|SELECTED_|COMPANY_|ONBOARDING_|TENANT_|OUTPUT_)[A-Z0-9_]+/)?.[0] ?? 'REVIEW_ACTION_FAILED';
    const e = new Error(code); e.code=code; throw e;
  }
  return data;
}


export async function getTenantIntakeInbox(adminClient, { tenantId, page=1, pageSize=50, state=null }) {
  assertUUID(tenantId,'INVALID_TENANT_ID');
  const states=['registered','stored','verified','quarantined','processing','completed','retryable_failure','dead_letter'];
  if(!Number.isSafeInteger(page)||page<1) fail('INVALID_INBOX_PAGE');
  if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>50) fail('INVALID_INBOX_PAGE_SIZE');
  if(state!==null&&!states.includes(state)) fail('INVALID_INBOX_STATE');
  const offset=(page-1)*pageSize;
  if(!Number.isSafeInteger(offset)||offset>100000) fail('INBOX_PAGE_OUT_OF_RANGE');
  let query=adminClient.from('intake_receipts')
    .select('id,provider,provider_event_id,attachment_reference,receipt_state,document_id,document_version_id,original_sha256,last_error_code,received_at,updated_at',{count:'exact'})
    .eq('tenant_id',tenantId);
  if(state) query=query.eq('receipt_state',state);
  const {data,error,count}=await query.order('received_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+pageSize-1);
  throwDb(error,'INTAKE_INBOX_LOAD_FAILED');
  const rows=data??[];
  // A receipt can materialize into more than one shipment (for example, a manifest
  // containing several bills). Resolve links by document ID without assuming a
  // one-receipt-to-one-shipment relationship. Every privileged lookup is tenant-scoped.
  const documentIds=[...new Set(rows.map(row=>row.document_id).filter(Boolean))];
  let shipmentLinks=[];
  if(documentIds.length){
    const {data:links,error:linksError}=await adminClient.from('shipment_documents')
      .select('document_id,shipment_id').eq('tenant_id',tenantId).in('document_id',documentIds).limit(500);
    throwDb(linksError,'INTAKE_INBOX_SHIPMENT_LINKS_LOAD_FAILED');
    shipmentLinks=links??[];
  }
  const shipmentsByDocument=new Map();
  for(const link of shipmentLinks){
    if(!documentIds.includes(link.document_id)||!link.shipment_id)continue;
    const ids=shipmentsByDocument.get(link.document_id)??[];
    if(!ids.includes(link.shipment_id))ids.push(link.shipment_id);
    shipmentsByDocument.set(link.document_id,ids);
  }
  const receipts=rows.map(row=>({...row,shipment_ids:shipmentsByDocument.get(row.document_id)??[]}));
  const total=Number.isSafeInteger(count)&&count>=0?count:null;
  return {receipts,total_count:total,page,page_size:pageSize,total_pages:total===null?null:Math.ceil(total/pageSize),has_previous:page>1,has_next:total===null?rows.length===pageSize:offset+rows.length<total};
}

export async function getTenantValidationProfiles(adminClient, { tenantId }) {
  assertUUID(tenantId,'INVALID_TENANT_ID');
  const { data, error } = await adminClient.from('tenant_validation_profiles')
    .select('id,name,version,rules,is_active,is_published,created_at,updated_at')
    .eq('tenant_id',tenantId).order('version',{ascending:false}).limit(50);
  throwDb(error,'VALIDATION_PROFILE_LOAD_FAILED');
  return data ?? [];
}

export async function runShipmentValidation(userClient, adminClient, { tenantId, shipmentId, userId }) {
  assertUUID(tenantId,'INVALID_TENANT_ID'); assertUUID(shipmentId,'INVALID_SHIPMENT_ID');
  await requireTenantPermission(userClient,{tenantId,userId,permission:'validation.run'});
  const [{data:shipment,error:shipmentError},{data:profiles,error:profileError}] = await Promise.all([
    adminClient.from('shipments').select('id,tenant_id,state,current_revision').eq('tenant_id',tenantId).eq('id',shipmentId).maybeSingle(),
    adminClient.from('tenant_validation_profiles').select('id,name,version,rules,is_active,is_published').eq('tenant_id',tenantId).eq('is_active',true).eq('is_published',true).limit(1),
  ]);
  throwDb(shipmentError,'SHIPMENT_LOAD_FAILED'); throwDb(profileError,'VALIDATION_PROFILE_LOAD_FAILED');
  if (!shipment) fail('SHIPMENT_NOT_FOUND');
  if (shipment.state==='approved'||shipment.state==='output_generated') fail('SHIPMENT_ALREADY_APPROVED');
  const profile=profiles?.[0]; if(!profile) fail('VALIDATION_PROFILE_NOT_PUBLISHED');
  const [{data:revision,error:revisionError},{data:links,error:linksError},{data:conflicts,error:conflictsError}] = await Promise.all([
    adminClient.from('shipment_revisions').select('revision_number,revision_hash,canonical_data').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).eq('revision_number',shipment.current_revision).maybeSingle(),
    adminClient.from('shipment_documents').select('document_id').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).limit(500),
    adminClient.from('conflicts').select('id,field_name,severity,status').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).eq('status','open').limit(500),
  ]);
  throwDb(revisionError,'SHIPMENT_REVISION_LOAD_FAILED'); throwDb(linksError,'SHIPMENT_DOCUMENT_LINKS_LOAD_FAILED'); throwDb(conflictsError,'CONFLICTS_LOAD_FAILED');
  if(!revision) fail('CURRENT_SHIPMENT_REVISION_MISSING');
  const { validateShipmentRevision } = await import('../core/shipment-validation.mjs');
  const result=validateShipmentRevision({canonicalData:revision.canonical_data,rules:profile.rules??[],openConflicts:conflicts??[],linkedDocumentCount:(links??[]).length});
  const persisted=await invokeReviewRpc(adminClient,'review_persist_validation_run',{
    p_tenant_id:tenantId,p_shipment_id:shipmentId,p_actor_user_id:userId,p_expected_revision:revision.revision_number,
    p_expected_revision_hash:revision.revision_hash,p_profile_id:profile.id,p_profile_version:profile.version,
    p_issues:result.issues,p_schema_version:result.schema_version,
  });
  return { ...persisted, issues:result.issues, profile:{id:profile.id,name:profile.name,version:profile.version} };
}
