import { createHash } from 'node:crypto';
import { buildProfileEvidence, validateCompanyOutputProfile, validateCsvColumnsAgainstSample, validateCsvOptionsAgainstSample, validateXmlMappingAgainstSample } from '../core/company-output-profile.mjs';
import { previewOutputProfile } from './output-profile-preview.mjs';
import { validateXsdBundle, normalizeSchemaPath } from '../output/xsd-validator.mjs';

function fail(code){const error=new Error(code);error.code=code;throw error;}
function db(error,code){if(error)fail(code);}
function rpc(client,name,args){return client.rpc(name,args).then(({data,error})=>{db(error,`${name.toUpperCase()}_FAILED`);return data;});}

export async function listPlatformCompanyOutputProfiles(adminClient,{tenantId}){
 const {data,error}=await adminClient.from('tenant_output_profiles').select('id,name,version,target_system,message_type,profile_key,csv_columns,csv_options,xml_mapping,xsd_storage_object_key,xsd_bundle_manifest_object_key,onboarding_session_id,onboarding_evidence,is_active,is_published,created_at,updated_at').eq('tenant_id',tenantId).order('version',{ascending:false}).limit(100);
 db(error,'PLATFORM_OUTPUT_PROFILE_LIST_FAILED');return data??[];
}

export async function savePlatformCompanyOutputProfileDraft(adminClient,{tenantId,actorUserId,sessionId,format,name,targetSystem,messageType,profileKey,sampleIds,csvColumns=[],csvOptions={},xmlMapping={},xsdStorageObjectKey=null,xsdBundleManifestObjectKey=null,csvHeaderConfirmed=false,reason}){
 if(typeof reason!=='string'||reason.trim().length<10||reason.trim().length>500)fail('PLATFORM_CHANGE_REASON_REQUIRED');
 const config=validateCompanyOutputProfile({format,sessionId,sampleIds,csvColumns,csvOptions,xmlMapping,xsdStorageObjectKey,xsdBundleManifestObjectKey});
 const {data:rows,error}=await adminClient.from('format_onboarding_samples').select('id,session_id,format,sha256_hex,scan_status,analysis_status,analysis_version,analysis_result').eq('tenant_id',tenantId).eq('session_id',sessionId).in('id',sampleIds);
 db(error,'OUTPUT_PROFILE_SAMPLE_LOOKUP_FAILED');
 const evidence=buildProfileEvidence({sessionId,sampleIds,sampleRows:rows??[],format});
 const matchingSample=(rows??[]).find(row=>row.format===format);
 if(format==='csv'){validateCsvColumnsAgainstSample(config.csvColumns,matchingSample?.analysis_result,{headerConfirmed:csvHeaderConfirmed});validateCsvOptionsAgainstSample(config.csvOptions,matchingSample?.analysis_result);const csvEvidence=evidence.find(item=>item.format==='csv');if(csvEvidence)csvEvidence.header_confirmed=true;}
 if(format==='xml')validateXmlMappingAgainstSample(config.xmlMapping,matchingSample?.analysis_result);
 const message=messageType??(format==='csv'?'custom':'awmds');
 const target=targetSystem??(format==='csv'?'generic':'asycuda_world');
 const key=profileKey??'default';
 if(format==='csv'&&(message!=='custom'||target!=='generic'))fail('INVALID_CSV_OUTPUT_PROFILE');
 if(format==='xml'&&(message==='custom'||target!=='asycuda_world'))fail('INVALID_XML_OUTPUT_PROFILE');
 return rpc(adminClient,'platform_save_company_output_profile_draft',{
  p_tenant_id:tenantId,p_actor_user_id:actorUserId,p_session_id:sessionId,p_name:name,p_target_system:target,p_message_type:message,p_profile_key:key,
  p_csv_columns:config.csvColumns,p_csv_options:config.csvOptions,p_xml_mapping:config.xmlMapping,p_xsd_storage_object_key:config.xsdStorageObjectKey,
  p_xsd_bundle_manifest_object_key:config.xsdBundleManifestObjectKey,p_evidence:evidence,p_reason:reason.trim(),
 });
}

export async function previewPlatformCompanyOutputProfile(adminClient,{tenantId,actorUserId,profileId,shipmentId,validateXmlAgainstXsdImpl}){
 return previewOutputProfile(adminClient,{tenantId,actorUserId,profileId,shipmentId,validateXmlAgainstXsdImpl,
  recordPreviewImpl:args=>rpc(adminClient,'platform_record_output_profile_preview',args)});
}

export async function publishPlatformCompanyOutputProfile(adminClient,{tenantId,actorUserId,profileId,reason}){
 if(typeof reason!=='string'||reason.trim().length<10||reason.trim().length>500)fail('PLATFORM_CHANGE_REASON_REQUIRED');
 return rpc(adminClient,'platform_publish_company_output_profile',{p_tenant_id:tenantId,p_actor_user_id:actorUserId,p_profile_id:profileId,p_reason:reason.trim()});
}

export async function uploadPlatformCompanyXsdBundle(adminClient,{tenantId,sessionId,actorUserId,files,rootSchemaPath,reason,validateXsdBundleImpl=validateXsdBundle}){
 if(typeof reason!=='string'||reason.trim().length<10||reason.trim().length>500)fail('PLATFORM_CHANGE_REASON_REQUIRED');
 if(!Array.isArray(files)||files.length<1||files.length>50)fail('INVALID_XSD_BUNDLE');
 const normalized=files.map(file=>({path:normalizeSchemaPath(file.path),content:file.content}));
 const root=normalizeSchemaPath(rootSchemaPath);
 const validation=await validateXsdBundleImpl({files:normalized,rootSchemaPath:root});
 const manifestFiles=normalized.map(file=>({path:file.path,sha256_hex:createHash('sha256').update(file.content).digest('hex'),size_bytes:file.content.length})).sort((a,b)=>a.path.localeCompare(b.path));
 const canonical=JSON.stringify({version:1,root_schema_path:root,files:manifestFiles});
 const bundleHash=createHash('sha256').update(canonical).digest('hex');
 const rootFile=normalized.find(file=>file.path===root);if(!rootFile)fail('OUTPUT_XSD_BUNDLE_ROOT_MISSING');
 const rootHash=createHash('sha256').update(rootFile.content).digest('hex');
 const rootKey=`${tenantId}/schemas/${rootHash}.xsd`;const manifestKey=`${tenantId}/schemas/bundles/${bundleHash}/manifest.json`;
 const storage=adminClient.storage.from('shipment-schemas');
 async function put(key,bytes,contentType){const {error}=await storage.upload(key,bytes,{contentType,upsert:false,cacheControl:'private, max-age=0'});if(!error)return;const {data,error:readError}=await storage.download(key);if(readError||!data)fail('OUTPUT_XSD_BUNDLE_STORAGE_FAILED');const existing=Buffer.from(await data.arrayBuffer());if(!existing.equals(bytes))fail('OUTPUT_XSD_BUNDLE_STORAGE_HASH_CONFLICT');}
 await put(rootKey,rootFile.content,'application/xml');
 const manifest={version:1,tenant_id:tenantId,root_schema_path:root,root_schema_sha256_hex:rootHash,bundle_sha256_hex:bundleHash,files:manifestFiles.map(item=>({...item,storage_object_key:item.path===root?rootKey:`${tenantId}/schemas/bundles/${bundleHash}/${item.path}`}))};
 for(const file of normalized){if(file.path!==root)await put(`${tenantId}/schemas/bundles/${bundleHash}/${file.path}`,file.content,'application/xml');}
 await put(manifestKey,Buffer.from(JSON.stringify(manifest),'utf8'),'application/json');
 await rpc(adminClient,'platform_record_xsd_bundle_upload',{p_tenant_id:tenantId,p_session_id:sessionId,p_actor_user_id:actorUserId,p_root_storage_key:rootKey,p_manifest_storage_key:manifestKey,p_bundle_sha256_hex:bundleHash,p_file_count:files.length,p_total_bytes:validation.total_bytes,p_reason:reason.trim()});
 return {root_schema_path:root,root_storage_object_key:rootKey,manifest_storage_object_key:manifestKey,root_sha256_hex:rootHash,bundle_sha256_hex:bundleHash,file_count:files.length,total_bytes:validation.total_bytes,dependency_count:validation.dependency_count,validated:true};
}
