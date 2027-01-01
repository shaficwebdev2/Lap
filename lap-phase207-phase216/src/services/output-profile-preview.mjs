import {createHash} from 'node:crypto';
import {generateShipmentCsv} from '../output/csv-generator.mjs';
import {generateMappedXml} from '../output/xml-generator.mjs';
import {validateXmlAgainstXsd,normalizeSchemaPath} from '../output/xsd-validator.mjs';
import {invokeReviewRpc} from './review-workspace.mjs';

function fail(code){const error=new Error(code);error.code=code;throw error;}
function throwDb(error,code){if(error)fail(code);}
function safeErrorCode(error){return String(error?.code??error?.message??'OUTPUT_PROFILE_PREVIEW_FAILED').toUpperCase().replace(/[^A-Z0-9_:-]/g,'_').slice(0,120)||'OUTPUT_PROFILE_PREVIEW_FAILED';}

async function loadXmlSchema(adminClient,tenantId,profile){
 const prefix=`${tenantId}/schemas/`;if(typeof profile.xsd_storage_object_key!=='string'||!profile.xsd_storage_object_key.startsWith(prefix)||!profile.xsd_storage_object_key.endsWith('.xsd'))fail('OUTPUT_XSD_STORAGE_SCOPE_INVALID');
 const storage=adminClient.storage.from('shipment-schemas');
 const {data:rootBlob,error:rootError}=await storage.download(profile.xsd_storage_object_key);if(rootError||!rootBlob)fail('OUTPUT_XSD_DOWNLOAD_FAILED');
 const xsd=Buffer.from(await rootBlob.arrayBuffer());const schemaSha256=createHash('sha256').update(xsd).digest('hex');
 const expectedRootHash=/\/schemas\/([a-f0-9]{64})\.xsd$/.exec(profile.xsd_storage_object_key)?.[1];if(!expectedRootHash||expectedRootHash!==schemaSha256)fail('OUTPUT_XSD_HASH_MISMATCH');
 if(!profile.xsd_bundle_manifest_object_key)return {xsd,schemaSha256,schemaBundleSha256:null,schemaFiles:null,rootSchemaPath:null};
 const manifestKey=profile.xsd_bundle_manifest_object_key;const bundlePrefix=`${tenantId}/schemas/bundles/`;
 if(!manifestKey.startsWith(bundlePrefix)||!manifestKey.endsWith('/manifest.json'))fail('OUTPUT_XSD_BUNDLE_STORAGE_SCOPE_INVALID');
 const {data:manifestBlob,error:manifestError}=await storage.download(manifestKey);if(manifestError||!manifestBlob)fail('OUTPUT_XSD_BUNDLE_MANIFEST_DOWNLOAD_FAILED');
 let manifest;try{manifest=JSON.parse(Buffer.from(await manifestBlob.arrayBuffer()).toString('utf8'));}catch{fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');}
 if(manifest?.version!==1||manifest.tenant_id!==tenantId||manifest.root_schema_sha256_hex!==schemaSha256||!Array.isArray(manifest.files)||manifest.files.length<1||manifest.files.length>50||typeof manifest.root_schema_path!=='string'||!/^[a-f0-9]{64}$/.test(manifest.bundle_sha256_hex))fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');
 try{if(normalizeSchemaPath(manifest.root_schema_path)!==manifest.root_schema_path)fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');}catch{fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');}
 const schemaFiles=[],seen=new Set();let total=0;
 for(const item of manifest.files){
  if(!item||typeof item.path!=='string'||typeof item.storage_object_key!=='string'||!/^[a-f0-9]{64}$/.test(item.sha256_hex)||!Number.isSafeInteger(item.size_bytes)||item.size_bytes<1||item.size_bytes>5*1024*1024)fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');
  const normalized=normalizeSchemaPath(item.path);if(normalized!==item.path||seen.has(normalized))fail('OUTPUT_XSD_BUNDLE_MANIFEST_INVALID');seen.add(normalized);
  const expectedKey=normalized===manifest.root_schema_path?profile.xsd_storage_object_key:`${tenantId}/schemas/bundles/${manifest.bundle_sha256_hex}/${normalized}`;
  if(item.storage_object_key!==expectedKey)fail('OUTPUT_XSD_BUNDLE_STORAGE_SCOPE_INVALID');
  const {data:blob,error}=await storage.download(item.storage_object_key);if(error||!blob)fail('OUTPUT_XSD_BUNDLE_FILE_DOWNLOAD_FAILED');
  const content=Buffer.from(await blob.arrayBuffer());if(content.length!==item.size_bytes||createHash('sha256').update(content).digest('hex')!==item.sha256_hex)fail('OUTPUT_XSD_BUNDLE_FILE_HASH_MISMATCH');
  total+=content.length;if(total>20*1024*1024)fail('OUTPUT_XSD_BUNDLE_SIZE_LIMIT');schemaFiles.push({path:normalized,content});
 }
 if(!seen.has(manifest.root_schema_path))fail('OUTPUT_XSD_BUNDLE_ROOT_MISSING');
 const canonical=JSON.stringify({version:1,root_schema_path:manifest.root_schema_path,files:manifest.files.map(({path,sha256_hex,size_bytes})=>({path,sha256_hex,size_bytes})).sort((a,b)=>a.path.localeCompare(b.path))});
 const schemaBundleSha256=createHash('sha256').update(canonical).digest('hex');
 if(schemaBundleSha256!==manifest.bundle_sha256_hex||!manifestKey.endsWith(`/${schemaBundleSha256}/manifest.json`))fail('OUTPUT_XSD_BUNDLE_HASH_MISMATCH');
 return {xsd,schemaSha256,schemaBundleSha256,schemaFiles,rootSchemaPath:manifest.root_schema_path};
}

export async function previewOutputProfile(adminClient,{tenantId,actorUserId,profileId,shipmentId,validateXmlAgainstXsdImpl=validateXmlAgainstXsd,recordPreviewImpl=null}){
 const {data:profile,error:profileError}=await adminClient.from('tenant_output_profiles').select('id,name,version,target_system,message_type,profile_key,csv_columns,csv_options,xml_mapping,xsd_storage_object_key,xsd_bundle_manifest_object_key,is_active,is_published').eq('tenant_id',tenantId).eq('id',profileId).maybeSingle();
 throwDb(profileError,'OUTPUT_PROFILE_LOAD_FAILED');if(!profile)fail('OUTPUT_PROFILE_NOT_FOUND');
 const [{data:shipment,error:shipmentError},{data:revisions,error:revisionError}]=await Promise.all([
  adminClient.from('shipments').select('id,tenant_id,display_reference,current_revision').eq('tenant_id',tenantId).eq('id',shipmentId).maybeSingle(),
  adminClient.from('shipment_revisions').select('revision_number,canonical_data').eq('tenant_id',tenantId).eq('shipment_id',shipmentId).order('revision_number',{ascending:false}).limit(1),
 ]);
 throwDb(shipmentError,'SHIPMENT_LOAD_FAILED');throwDb(revisionError,'SHIPMENT_REVISION_LOAD_FAILED');if(!shipment)fail('SHIPMENT_NOT_FOUND');
 const revision=(revisions??[])[0];if(!revision||revision.revision_number!==shipment.current_revision)fail('CURRENT_SHIPMENT_REVISION_MISSING');
 const outputType=profile.message_type==='custom'?'csv':'xml';
 try{
  let output,schemaValidated=false,schemaSha256=null,schemaBundleSha256=null;
  if(outputType==='csv'){
   if(!Array.isArray(profile.csv_columns)||profile.csv_columns.length===0)fail('CSV_OUTPUT_PROFILE_HAS_NO_COLUMNS');
   output=generateShipmentCsv({canonicalData:revision.canonical_data,displayReference:shipment.display_reference,columns:profile.csv_columns,options:profile.csv_options??{}});
  }else{
   if(profile.target_system!=='asycuda_world'||!profile.xml_mapping?.root||!profile.xsd_storage_object_key)fail('XML_MAPPING_OR_XSD_NOT_CONFIGURED');
   const schema=await loadXmlSchema(adminClient,tenantId,profile);schemaSha256=schema.schemaSha256;schemaBundleSha256=schema.schemaBundleSha256;
   output=generateMappedXml({data:{...revision.canonical_data,display_reference:shipment.display_reference},mapping:profile.xml_mapping});
   await validateXmlAgainstXsdImpl({xml:Buffer.from(output,'utf8'),xsd:schema.xsd,...(schema.schemaFiles?{schemaFiles:schema.schemaFiles,rootSchemaPath:schema.rootSchemaPath}:{})});
   schemaValidated=true;
  }
  const bytes=Buffer.from(output,'utf8');if(bytes.length>10*1024*1024)fail('OUTPUT_SIZE_LIMIT_EXCEEDED');
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const recordPreview=recordPreviewImpl??(args=>invokeReviewRpc(adminClient,'review_record_output_profile_preview',args));
  const run=await recordPreview({p_tenant_id:tenantId,p_actor_user_id:actorUserId,p_profile_id:profile.id,p_shipment_id:shipmentId,p_revision_number:revision.revision_number,p_output_type:outputType,p_output_sha256_hex:sha256,p_schema_validated:schemaValidated,p_passed:true,p_error_code:null});
  const maxPreviewChars=100000;
  return {preview_run:run,profile:{id:profile.id,version:profile.version,target_system:profile.target_system,message_type:profile.message_type,profile_key:profile.profile_key},shipment:{id:shipment.id,display_reference:shipment.display_reference,revision_number:revision.revision_number},output_type:outputType,output_sha256_hex:sha256,output_size_bytes:bytes.length,schema_validated:schemaValidated,schema_sha256_hex:schemaSha256,schema_bundle_sha256_hex:schemaBundleSha256,preview:output.slice(0,maxPreviewChars),preview_truncated:output.length>maxPreviewChars};
 }catch(error){
  const code=safeErrorCode(error);
  await (recordPreviewImpl??(args=>invokeReviewRpc(adminClient,'review_record_output_profile_preview',args)))({p_tenant_id:tenantId,p_actor_user_id:actorUserId,p_profile_id:profile.id,p_shipment_id:shipmentId,p_revision_number:revision.revision_number,p_output_type:outputType,p_output_sha256_hex:null,p_schema_validated:false,p_passed:false,p_error_code:code});
  if(error.code)throw error;fail(code);
 }
}
