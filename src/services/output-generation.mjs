import { createHash } from 'node:crypto';
import { DEFAULT_SHIPMENT_CSV_COLUMNS, generateShipmentCsv } from '../output/csv-generator.mjs';
import { generateMappedXml } from '../output/xml-generator.mjs';
import { validateXmlAgainstXsd, normalizeSchemaPath } from '../output/xsd-validator.mjs';
import { requireTenantPermission, invokeReviewRpc } from './review-workspace.mjs';

function fail(code){const e=new Error(code);e.code=code;throw e;}
function throwDb(error,code){if(error)fail(code);}
const BUCKET='shipment-outputs';
const GENERATOR_VERSION='shipment-output-v1.1.0';

async function loadApprovedRevision(adminClient,{tenantId,shipmentId}){
 const [{data:shipment,error:se},{data:revision,error:re},{data:approvals,error:ae}] = await Promise.all([
  adminClient.from('shipments').select('id,tenant_id,display_reference,state,current_revision').eq('tenant_id',tenantId).eq('id',shipmentId).maybeSingle(),
  adminClient.from('shipment_revisions').select('revision_number,revision_hash,canonical_data').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).order('revision_number',{ascending:false}).limit(1),
  adminClient.from('approvals').select('id,revision_number,revision_hash,validation_run_id').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).order('created_at',{ascending:false}).limit(1),
 ]);
 throwDb(se,'SHIPMENT_LOAD_FAILED');throwDb(re,'SHIPMENT_REVISION_LOAD_FAILED');throwDb(ae,'SHIPMENT_APPROVAL_LOAD_FAILED');
 if(!shipment)fail('SHIPMENT_NOT_FOUND');
 if(!['approved','output_generated'].includes(shipment.state))fail('SHIPMENT_NOT_APPROVED_FOR_OUTPUT');
 const current=(revision??[])[0], approval=(approvals??[])[0];
 if(!current||current.revision_number!==shipment.current_revision)fail('CURRENT_SHIPMENT_REVISION_MISSING');
 if(!approval||approval.revision_number!==current.revision_number||approval.revision_hash!==current.revision_hash)fail('SHIPMENT_APPROVAL_NOT_FOUND');
 const [{data:run,error:ve},{data:issues,error:ie},{data:conflicts,error:ce}] = await Promise.all([
  adminClient.from('validation_runs').select('id,revision_number,revision_hash').eq('tenant_id',tenantId).eq('id',approval.validation_run_id).maybeSingle(),
  adminClient.from('validation_issues').select('id,severity,resolved_at').eq('tenant_id',tenantId).eq('validation_run_id',approval.validation_run_id).limit(2001),
  adminClient.from('conflicts').select('id,severity,status').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).eq('status','open').limit(501),
 ]);
 throwDb(ve,'VALIDATION_RUN_LOAD_FAILED');throwDb(ie,'VALIDATION_ISSUES_LOAD_FAILED');throwDb(ce,'CONFLICTS_LOAD_FAILED');
 if(!run||run.revision_number!==current.revision_number||run.revision_hash!==current.revision_hash)fail('CURRENT_REVISION_NOT_VALIDATED');
 // Fetch one beyond each safety ceiling so truncation can never hide a blocker.
 if((issues??[]).length>2000)fail('VALIDATION_ISSUE_SET_EXCEEDS_SAFE_LIMIT');
 if((conflicts??[]).length>500)fail('SHIPMENT_CONFLICT_SET_EXCEEDS_SAFE_LIMIT');
 if((issues??[]).some(x=>x.severity==='blocker'&&!x.resolved_at))fail('UNRESOLVED_VALIDATION_BLOCKERS');
 if((conflicts??[]).some(x=>x.severity==='blocker'))fail('UNRESOLVED_SHIPMENT_CONFLICTS');
 return {shipment,revision:current,approval};
}

async function loadActiveOutputProfile(adminClient,tenantId,{targetSystem='generic',messageType='custom',profileKey='default'}={}){const {data,error}=await adminClient.from('tenant_output_profiles').select('id,name,version,target_system,message_type,profile_key,csv_columns,csv_options,xml_mapping,xsd_storage_object_key,xsd_bundle_manifest_object_key,is_active,is_published').eq('tenant_id',tenantId).eq('target_system',targetSystem).eq('message_type',messageType).eq('profile_key',profileKey).eq('is_active',true).eq('is_published',true).limit(1);throwDb(error,'OUTPUT_PROFILE_LOAD_FAILED');return (data??[])[0]??null;}

export async function getTenantOutputProfiles(adminClient,{tenantId,limit=100,beforeVersion=null}){const safeLimit=Math.max(1,Math.min(100,Number(limit)||100));let query=adminClient.from('tenant_output_profiles').select('id,name,version,target_system,message_type,profile_key,csv_columns,csv_options,xml_mapping,xsd_storage_object_key,xsd_bundle_manifest_object_key,is_active,is_published,created_at,updated_at').eq('tenant_id',tenantId);if(beforeVersion!==null)query=query.lt('version',beforeVersion);const {data,error}=await query.order('version',{ascending:false}).limit(safeLimit+1);throwDb(error,'OUTPUT_PROFILE_LOAD_FAILED');const rows=data??[];const hasMore=rows.length>safeLimit;const profiles=rows.slice(0,safeLimit);return {profiles,next_before_version:hasMore?profiles.at(-1)?.version??null:null};}

export async function generateCsvOutput(userClient,adminClient,{tenantId,shipmentId,userId,targetSystem='generic',profileKey='default'}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'outputs.generate'});
 if(typeof targetSystem!=='string'||! /^[a-z][a-z0-9_-]{1,39}$/.test(targetSystem)||typeof profileKey!=='string'||! /^[a-z][a-z0-9_-]{1,59}$/.test(profileKey))fail('INVALID_CSV_PROFILE_SCOPE');
 const {shipment,revision,approval}=await loadApprovedRevision(adminClient,{tenantId,shipmentId});
 const profile=await loadActiveOutputProfile(adminClient,tenantId,{targetSystem,messageType:'custom',profileKey});
 if(!profile && (targetSystem!=='generic'||profileKey!=='default'))fail('CSV_OUTPUT_PROFILE_NOT_FOUND');
 if(profile && (!Array.isArray(profile.csv_columns)||profile.csv_columns.length===0))fail('CSV_OUTPUT_PROFILE_HAS_NO_COLUMNS');
 const columns=profile?.csv_columns?.length?profile.csv_columns:DEFAULT_SHIPMENT_CSV_COLUMNS;
 const csv=generateShipmentCsv({canonicalData:revision.canonical_data,displayReference:shipment.display_reference,columns,options:profile?.csv_options??{}});
 const bytes=Buffer.from(csv,'utf8');
 if(bytes.length>10*1024*1024)fail('OUTPUT_SIZE_LIMIT_EXCEEDED');
 const sha256=createHash('sha256').update(bytes).digest('hex');
 const key=`${tenantId}/${shipmentId}/revision-${revision.revision_number}/csv-${sha256}.csv`;
 let createdObject=false;
 const storage=adminClient.storage.from(BUCKET);
 const {error:uploadError}=await storage.upload(key,bytes,{contentType:'text/csv',upsert:false,cacheControl:'private, max-age=0'});
 if(uploadError){
  const {data:existing,error:downloadError}=await storage.download(key);
  if(downloadError||!existing)fail('OUTPUT_STORAGE_UPLOAD_FAILED');
  const existingBytes=Buffer.from(await existing.arrayBuffer());
  const existingHash=createHash('sha256').update(existingBytes).digest('hex');
  if(existingHash!==sha256)fail('OUTPUT_STORAGE_IDEMPOTENCY_CONFLICT');
 } else createdObject=true;
 try{
  const result=await invokeReviewRpc(adminClient,'review_record_generated_output_v2',{
   p_tenant_id:tenantId,p_shipment_id:shipmentId,p_actor_user_id:userId,p_revision_number:revision.revision_number,p_revision_hash:revision.revision_hash,
   p_approval_id:approval.id,p_output_type:'csv',p_profile_version:profile?.version??1,p_generator_version:GENERATOR_VERSION,
   p_output_profile_id:profile?.id??null,p_target_system:profile?.target_system??targetSystem,p_message_type:profile?.message_type??'custom',p_profile_key:profile?.profile_key??profileKey,p_schema_sha256_hex:null,
   p_storage_bucket:BUCKET,p_storage_object_key:key,p_sha256_hex:sha256,
  });
  return {...result,created_at:new Date().toISOString(),download_ready:true,profile_version:profile?.version??1,target_system:profile?.target_system??targetSystem,profile_key:profile?.profile_key??profileKey};
 }catch(error){if(createdObject)await storage.remove([key]).catch(()=>{});throw error;}
}

export async function generateXmlOutput(userClient,adminClient,{tenantId,shipmentId,userId,messageType='awmds',profileKey='default',validateXmlAgainstXsdImpl=validateXmlAgainstXsd}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'outputs.generate'});
 const {shipment,revision,approval}=await loadApprovedRevision(adminClient,{tenantId,shipmentId});
 if(!['awmds','awbolds','sad'].includes(messageType)||! /^[a-z][a-z0-9_-]{1,59}$/.test(profileKey))fail('INVALID_ASYCUDA_MESSAGE_TYPE');
 const profile=await loadActiveOutputProfile(adminClient,tenantId,{targetSystem:'asycuda_world',messageType,profileKey});
 if(!profile||!profile.xml_mapping?.root||!profile.xsd_storage_object_key)fail('ASYCUDA_XML_PROFILE_AND_UGANDA_SCHEMA_REQUIRED');
 const expectedPrefix=`${tenantId}/schemas/`;if(!profile.xsd_storage_object_key.startsWith(expectedPrefix)||!profile.xsd_storage_object_key.endsWith('.xsd'))fail('OUTPUT_XSD_STORAGE_SCOPE_INVALID');
 const schemaStorage=adminClient.storage.from('shipment-schemas');
 const {data:schemaBlob,error:schemaError}=await schemaStorage.download(profile.xsd_storage_object_key);if(schemaError||!schemaBlob)fail('OUTPUT_XSD_DOWNLOAD_FAILED');
 const xsd=Buffer.from(await schemaBlob.arrayBuffer());
 const schemaSha256=createHash('sha256').update(xsd).digest('hex');
 const expectedSchemaHash=/\/schemas\/([a-f0-9]{64})\.xsd$/.exec(profile.xsd_storage_object_key)?.[1];
 if(!expectedSchemaHash||expectedSchemaHash!==schemaSha256)fail('OUTPUT_XSD_HASH_MISMATCH');
 const xml=generateMappedXml({data:{...revision.canonical_data,display_reference:shipment.display_reference},mapping:profile.xml_mapping});
 let schemaBundleSha256=null;
 if(profile.xsd_bundle_manifest_object_key){
  const expectedManifestPrefix=`${tenantId}/schemas/bundles/`;
  if(!profile.xsd_bundle_manifest_object_key.startsWith(expectedManifestPrefix)||!profile.xsd_bundle_manifest_object_key.endsWith('/manifest.json'))fail('OUTPUT_XSD_BUNDLE_STORAGE_SCOPE_INVALID');
  const {data:manifestBlob,error:manifestError}=await schemaStorage.download(profile.xsd_bundle_manifest_object_key);if(manifestError||!manifestBlob)fail('OUTPUT_XSD_BUNDLE_MANIFEST_DOWNLOAD_FAILED');
  let manifest;try{manifest=JSON.parse(Buffer.from(await manifestBlob.arrayBuffer()).toString('utf8'));}catch{fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');}
  if(manifest?.version!==1||manifest.tenant_id!==tenantId||manifest.root_schema_sha256_hex!==schemaSha256||!Array.isArray(manifest.files)||manifest.files.length<1||manifest.files.length>50||typeof manifest.root_schema_path!=='string'||!/^[a-f0-9]{64}$/.test(manifest.bundle_sha256_hex))fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');
  try{if(normalizeSchemaPath(manifest.root_schema_path)!==manifest.root_schema_path)fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');}catch{fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');}
  const schemaFiles=[];const seen=new Set();let total=0;
  for(const item of manifest.files){
   if(!item||typeof item.path!=='string'||typeof item.storage_object_key!=='string'||!/^[a-f0-9]{64}$/.test(item.sha256_hex)||!Number.isSafeInteger(item.size_bytes)||item.size_bytes<1||item.size_bytes>5*1024*1024)fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');
   const normalized=normalizeSchemaPath(item.path);if(normalized!==item.path||seen.has(normalized))fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');seen.add(normalized);
   const expectedKey=normalized===manifest.root_schema_path?profile.xsd_storage_object_key:`${tenantId}/schemas/bundles/${manifest.bundle_sha256_hex}/${normalized}`;
   if(item.storage_object_key!==expectedKey)fail('OUTPUT_XSD_BUNDLE_STORAGE_SCOPE_INVALID');
   const {data:blob,error}=await schemaStorage.download(item.storage_object_key);if(error||!blob)fail('OUTPUT_XSD_BUNDLE_FILE_DOWNLOAD_FAILED');
   const content=Buffer.from(await blob.arrayBuffer());if(content.length!==item.size_bytes||createHash('sha256').update(content).digest('hex')!==item.sha256_hex)fail('OUTPUT_XSD_BUNDLE_FILE_HASH_MISMATCH');
   total+=content.length;if(total>20*1024*1024)fail('OUTPUT_XSD_BUNDLE_SIZE_LIMIT');schemaFiles.push({path:normalized,content});
  }
  if(!seen.has(manifest.root_schema_path))fail('OUTPUT_XSD_BUNDLE_ROOT_MISSING');
  const canonical=JSON.stringify({version:1,root_schema_path:manifest.root_schema_path,files:manifest.files.map(({path,sha256_hex,size_bytes})=>({path,sha256_hex,size_bytes})).sort((a,b)=>a.path.localeCompare(b.path))});
  schemaBundleSha256=createHash('sha256').update(canonical).digest('hex');
  if(schemaBundleSha256!==manifest.bundle_sha256_hex||!profile.xsd_bundle_manifest_object_key.endsWith(`/${schemaBundleSha256}/manifest.json`))fail('OUTPUT_XSD_BUNDLE_HASH_MISMATCH');
  await validateXmlAgainstXsdImpl({xml:Buffer.from(xml,'utf8'),schemaFiles,rootSchemaPath:manifest.root_schema_path});
 }else{
  await validateXmlAgainstXsdImpl({xml:Buffer.from(xml,'utf8'),xsd});
 }
 const bytes=Buffer.from(xml,'utf8');if(bytes.length>10*1024*1024)fail('OUTPUT_SIZE_LIMIT_EXCEEDED');
 const sha256=createHash('sha256').update(bytes).digest('hex');const key=`${tenantId}/${shipmentId}/revision-${revision.revision_number}/xml-${sha256}.xml`;const storage=adminClient.storage.from(BUCKET);let createdObject=false;
 const {error:uploadError}=await storage.upload(key,bytes,{contentType:'application/xml',upsert:false,cacheControl:'private, max-age=0'});
 if(uploadError){const {data:existing,error:downloadError}=await storage.download(key);if(downloadError||!existing)fail('OUTPUT_STORAGE_UPLOAD_FAILED');const existingHash=createHash('sha256').update(Buffer.from(await existing.arrayBuffer())).digest('hex');if(existingHash!==sha256)fail('OUTPUT_STORAGE_IDEMPOTENCY_CONFLICT');}else createdObject=true;
 try{const result=await invokeReviewRpc(adminClient,'review_record_generated_output_v3',{p_tenant_id:tenantId,p_shipment_id:shipmentId,p_actor_user_id:userId,p_revision_number:revision.revision_number,p_revision_hash:revision.revision_hash,p_approval_id:approval.id,p_output_type:'xml',p_profile_version:profile.version,p_generator_version:GENERATOR_VERSION,p_output_profile_id:profile.id,p_target_system:profile.target_system,p_message_type:profile.message_type,p_profile_key:profile.profile_key,p_schema_sha256_hex:schemaSha256,p_schema_bundle_sha256_hex:schemaBundleSha256,p_storage_bucket:BUCKET,p_storage_object_key:key,p_sha256_hex:sha256});return {...result,created_at:new Date().toISOString(),download_ready:true,schema_validated:true,profile_version:profile.version,message_type:messageType,profile_key:profile.profile_key,schema_sha256_hex:schemaSha256,schema_bundle_sha256_hex:schemaBundleSha256};}catch(error){if(createdObject)await storage.remove([key]).catch(()=>{});throw error;}
}

export async function listShipmentOutputs(userClient,{tenantId,shipmentId,userId}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'outputs.download'});
 const {data,error}=await userClient.from('outputs').select('id,shipment_id,output_type,profile_or_template_version,generator_version,output_profile_id,target_system,message_type,profile_key,schema_sha256_hex,schema_bundle_sha256_hex,storage_bucket,storage_object_key,sha256_hex,created_at').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).order('created_at',{ascending:false}).limit(100);
 throwDb(error,'OUTPUT_LIST_FAILED');
 return data??[];
}

export async function createOutputDownloadUrl(userClient,adminClient,{tenantId,outputId,userId}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'outputs.download'});
 const {data:output,error}=await userClient.from('outputs').select('id,tenant_id,shipment_id,output_type,output_profile_id,target_system,message_type,profile_key,schema_sha256_hex,schema_bundle_sha256_hex,storage_bucket,storage_object_key,sha256_hex').eq('tenant_id',tenantId).eq('id',outputId).maybeSingle();
 throwDb(error,'OUTPUT_LOAD_FAILED');if(!output)fail('OUTPUT_NOT_FOUND');
 const extension=output.output_type==='csv'?'csv':'xml';
 const prefix=`${tenantId}/${output.shipment_id}/revision-`;
 if(output.storage_bucket!==BUCKET||!output.storage_object_key.startsWith(prefix)||!output.storage_object_key.endsWith(`-${output.sha256_hex}.${extension}`))fail('OUTPUT_STORAGE_SCOPE_INVALID');
 const {data,error:signedError}=await adminClient.storage.from(BUCKET).createSignedUrl(output.storage_object_key,120);
 if(signedError||!data?.signedUrl)fail('OUTPUT_SIGNED_URL_FAILED');
 return {output_id:output.id,output_type:output.output_type,output_profile_id:output.output_profile_id,target_system:output.target_system,message_type:output.message_type,profile_key:output.profile_key,schema_sha256_hex:output.schema_sha256_hex,schema_bundle_sha256_hex:output.schema_bundle_sha256_hex,sha256_hex:output.sha256_hex,signed_url:data.signedUrl,expires_in_seconds:120};
}
