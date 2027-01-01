import { createHash } from 'node:crypto';
import { reconcileShipmentDocuments } from '../document-processing/shipment-reconciliation.mjs';
import { invokeReviewRpc, requireTenantPermission } from './review-workspace.mjs';
function fail(code){const e=new Error(code);e.code=code;throw e;}
function throwDb(error,code){if(error)fail(code);}

export async function runTenantReconciliation(userClient,adminClient,{tenantId,userId}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'reconciliation.run'});
 const [{data:allDocs,error:docsError},{data:links,error:linksError}] = await Promise.all([
  adminClient.from('documents').select('id,tenant_id,document_type,current_version,created_at').eq('tenant_id',tenantId).order('created_at',{ascending:false}).limit(1001),
  adminClient.from('shipment_documents').select('document_id').eq('tenant_id',tenantId).limit(50000),
 ]);
 throwDb(docsError,'RECONCILIATION_DOCUMENT_SCAN_FAILED');throwDb(linksError,'RECONCILIATION_LINK_SCAN_FAILED');
 if((allDocs??[]).length>1000)fail('RECONCILIATION_DOCUMENT_SCAN_LIMIT_REACHED');
 const linked=new Set((links??[]).map(x=>x.document_id));
 const docs=(allDocs??[]).filter(d=>d.document_type==='cargo_manifest'||!linked.has(d.id));
 if(!docs.length)return {created_count:0,existing_count:0,proposals:[],diagnostics:{inputDocumentCount:0,matchedPairCount:0,shipmentGroupCount:0,conflictCount:0,weakSuggestionCount:0}};
 const docIds=docs.map(d=>d.id);
 const {data:runs,error:runsError}=await adminClient.from('document_processing_runs').select('id,document_id,document_version_id,run_number,status,classification').eq('tenant_id',tenantId).in('document_id',docIds).order('run_number',{ascending:false}).limit(10000);
 throwDb(runsError,'RECONCILIATION_PROCESSING_RUN_SCAN_FAILED');
 // Select the newest attempt first, regardless of outcome. Never fall back to an older
 // successful extraction when a newer attempt failed, was cancelled, or is still running.
 const newestRuns=new Map();for(const run of runs??[])if(!newestRuns.has(run.document_id))newestRuns.set(run.document_id,run);
 const eligibleStatuses=new Set(['succeeded','needs_review']);
 const latestRuns=new Map([...newestRuns].filter(([,run])=>eligibleStatuses.has(run.status)));
 const runIds=[...new Set([...latestRuns.values()].map(x=>x.id))];
 if(!runIds.length)return {created_count:0,existing_count:0,proposals:[],diagnostics:{inputDocumentCount:0,matchedPairCount:0,shipmentGroupCount:0,conflictCount:0,weakSuggestionCount:0,documentsWithoutEligibleLatestRun:docs.length}};
 const {data:fields,error:fieldsError}=await adminClient.from('extracted_fields').select('id,processing_run_id,field_name,candidate_index,value_json,field_state,review_required,ocr_confidence,extraction_confidence,confidence_status,calibration_version,reason_codes,validation_status,conflict_status,risk_level').eq('tenant_id',tenantId).in('processing_run_id',runIds).order('field_name').limit(30000);
 throwDb(fieldsError,'RECONCILIATION_FIELD_SCAN_FAILED');
 const fieldIds=(fields??[]).map(f=>f.id);let evidence=[];
 if(fieldIds.length){const result=await adminClient.from('field_evidence').select('id,extracted_field_id,page_number,source_text,evidence_kind,bounding_box,table_reference').eq('tenant_id',tenantId).in('extracted_field_id',fieldIds).order('page_number',{ascending:true}).limit(50000);throwDb(result.error,'RECONCILIATION_EVIDENCE_SCAN_FAILED');evidence=result.data??[];}
 const fieldById=new Map((fields??[]).map(f=>[f.id,f]));
 const evidenceWithFields=evidence.map(e=>({...e,field_name:fieldById.get(e.extracted_field_id)?.field_name??null}));
 const documents=docs.filter(d=>latestRuns.has(d.id)).map(d=>{
  const run=latestRuns.get(d.id);const runFields=(fields??[]).filter(f=>f.processing_run_id===run.id);
  return {documentId:d.id,tenantId,documentType:d.document_type,fields:runFields,evidence:evidenceWithFields.filter(e=>runFields.some(f=>f.id===e.extracted_field_id))};
 }).filter(d=>d.fields.length>0);
 const result=reconcileShipmentDocuments(documents);
 const proposals=result.shipments.map(group=>{
  const ids=[...group.documentIds].sort();const set=new Set(ids);
  const matches=result.matches.filter(m=>m.documentIds.every(id=>set.has(id)));
  const matchedIdentifiers=matches.flatMap(m=>m.matchedIdentifiers);
  const conflicts=result.conflicts.filter(c=>c.shipmentDocumentIds.length===ids.length&&c.shipmentDocumentIds.every(id=>set.has(id))).map(c=>{
   const candidateValues=[...new Set(c.values.flatMap(v=>v.rawValues??[]).map(String))];
   return {field_name:c.field,severity:c.severity==='critical'?'blocker':c.severity==='high'?'warning':'info',candidate_values:candidateValues,details:{reason_code:c.reasonCode,values:c.values}};
  }).filter(c=>c.candidate_values.length>1);
  const sourceDocuments=ids.map(documentId=>{
   const doc=docs.find(x=>x.id===documentId);const run=latestRuns.get(documentId);
   const runFields=(fields??[]).filter(f=>f.processing_run_id===run.id).sort((a,b)=>(a.field_name<b.field_name?-1:a.field_name>b.field_name?1:0)||a.candidate_index-b.candidate_index||(a.id<b.id?-1:a.id>b.id?1:0));
   const idsForFields=new Set(runFields.map(f=>f.id));
   const runEvidence=evidence.filter(e=>idsForFields.has(e.extracted_field_id)).sort((a,b)=>a.extracted_field_id.localeCompare(b.extracted_field_id)||((a.page_number??0)-(b.page_number??0))||a.id.localeCompare(b.id));
   return {document_id:documentId,document_version:doc.current_version,processing_run_id:run.id,document_version_id:run.document_version_id,run_number:run.run_number,run_status:run.status,fields:runFields.map(f=>({id:f.id,field_name:f.field_name,candidate_index:f.candidate_index,value_json:f.value_json??null,field_state:f.field_state,review_required:f.review_required,ocr_confidence:f.ocr_confidence??null,extraction_confidence:f.extraction_confidence??null,confidence_status:f.confidence_status,calibration_version:f.calibration_version??null,reason_codes:f.reason_codes??[],validation_status:f.validation_status,conflict_status:f.conflict_status,risk_level:f.risk_level})),evidence:runEvidence.map(e=>({id:e.id,extracted_field_id:e.extracted_field_id,page_number:e.page_number??null,source_text:e.source_text,evidence_kind:e.evidence_kind,bounding_box:e.bounding_box??null,table_reference:e.table_reference??null}))};
  });
  const payload={document_ids:ids,matched_identifiers:matchedIdentifiers,conflicts,source_snapshot:{version:1,documents:sourceDocuments}};
  const proposal_hash=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return {...payload,proposal_hash};
 });
 let persisted={created_count:0,existing_count:0,proposals:[]};
 if(proposals.length)persisted=await invokeReviewRpc(adminClient,'review_create_reconciliation_proposals',{p_tenant_id:tenantId,p_actor_user_id:userId,p_proposals:proposals});
 return {...persisted,diagnostics:{...result.diagnostics,documentsWithoutEligibleLatestRun:docs.length-(latestRuns.size),documentsWithoutExtractedFields:docs.filter(d=>latestRuns.has(d.id)&&!(fields??[]).some(f=>f.processing_run_id===latestRuns.get(d.id).id)).length,proposalsPersisted:proposals.length}};
}

export async function listTenantReconciliationProposals(userClient,{tenantId,userId}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'shipments.read'});
 const {data,error}=await userClient.from('shipment_reconciliation_proposals').select('id,proposal_hash,status,matched_identifiers,conflicts,created_at,accepted_at,accepted_by,rejected_at,rejected_by,rejection_reason,reopened_at,reopened_by,lifecycle_version,shipment_id').eq('tenant_id',tenantId).order('created_at',{ascending:false}).limit(100);
 throwDb(error,'RECONCILIATION_PROPOSAL_LIST_FAILED');const proposals=data??[];const ids=proposals.map(p=>p.id);let docs=[],events=[];
 if(ids.length){
  const [docResult,eventResult]=await Promise.all([
   userClient.from('shipment_reconciliation_proposal_documents').select('proposal_id,document_id').eq('tenant_id',tenantId).in('proposal_id',ids).limit(10000),
   userClient.from('reconciliation_proposal_lifecycle_events').select('id,proposal_id,event_type,from_status,to_status,actor_user_id,reason,lifecycle_version,metadata,created_at').eq('tenant_id',tenantId).in('proposal_id',ids).order('created_at',{ascending:true}).order('id',{ascending:true}).limit(10000)
  ]);
  throwDb(docResult.error,'RECONCILIATION_PROPOSAL_DOCUMENTS_LOAD_FAILED');throwDb(eventResult.error,'RECONCILIATION_PROPOSAL_EVENTS_LOAD_FAILED');docs=docResult.data??[];events=eventResult.data??[];
 }
 return proposals.map(p=>({...p,document_ids:docs.filter(d=>d.proposal_id===p.id).map(d=>d.document_id),lifecycle_events:events.filter(e=>e.proposal_id===p.id)}));
}

export async function acceptTenantReconciliationProposal(userClient,adminClient,{tenantId,proposalId,userId}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'reconciliation.accept'});
 return invokeReviewRpc(adminClient,'review_accept_reconciliation_proposal',{p_tenant_id:tenantId,p_proposal_id:proposalId,p_actor_user_id:userId});
}

export async function rejectTenantReconciliationProposal(userClient,adminClient,{tenantId,proposalId,userId,reason}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'reconciliation.accept'});
 if(typeof reason!=='string'||reason.trim().length<10||reason.trim().length>1000)fail('RECONCILIATION_REJECTION_REASON_REQUIRED');
 return invokeReviewRpc(adminClient,'review_reject_reconciliation_proposal',{p_tenant_id:tenantId,p_proposal_id:proposalId,p_actor_user_id:userId,p_reason:reason.trim()});
}

export async function reopenTenantReconciliationProposal(userClient,adminClient,{tenantId,proposalId,userId,reason}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'reconciliation.accept'});
 if(typeof reason!=='string'||reason.trim().length<10||reason.trim().length>1000)fail('RECONCILIATION_REOPEN_REASON_REQUIRED');
 return invokeReviewRpc(adminClient,'review_reopen_reconciliation_proposal',{p_tenant_id:tenantId,p_proposal_id:proposalId,p_actor_user_id:userId,p_reason:reason.trim()});
}
