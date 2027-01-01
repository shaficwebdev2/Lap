import { readRawBody } from './raw-body.mjs';
import { authenticateReviewRequest, requireTenantPermission } from '../services/review-workspace.mjs';
import { createOutputDownloadUrl, generateCsvOutput, generateXmlOutput, getTenantOutputProfiles, listShipmentOutputs } from '../services/output-generation.mjs';
import { invokeReviewRpc, getTenantPermissions } from '../services/review-workspace.mjs';
import { createHash } from 'node:crypto';
import { previewOutputProfile } from '../services/output-profile-preview.mjs';
import { validateXsdSchema, validateXsdBundle, validateXmlAgainstXsd, normalizeSchemaPath } from '../output/xsd-validator.mjs';
import { DEFAULT_SHIPMENT_CSV_COLUMNS, validateCsvColumns } from '../output/csv-generator.mjs';
import { validateXmlMapping } from '../output/xml-generator.mjs';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const CSV=new RegExp(`^/api/v1/tenants/(${UUID})/shipments/(${UUID})/outputs/csv$`);
const XML=new RegExp(`^/api/v1/tenants/(${UUID})/shipments/(${UUID})/outputs/xml$`);
const LIST=new RegExp(`^/api/v1/tenants/(${UUID})/shipments/(${UUID})/outputs$`);
const DOWNLOAD=new RegExp(`^/api/v1/tenants/(${UUID})/outputs/(${UUID})/download$`);
const PROFILE=new RegExp(`^/api/v1/tenants/(${UUID})/output-profile$`);
const XSD=new RegExp(`^/api/v1/tenants/(${UUID})/output-profile/xsd$`);
const XSD_BUNDLE=new RegExp(`^/api/v1/tenants/(${UUID})/output-profile/xsd-bundle$`);
const PREVIEW=new RegExp(`^/api/v1/tenants/(${UUID})/output-profile/preview$`);
const CHANGE_REQUESTS=new RegExp(`^/api/v1/tenants/(${UUID})/output-profile/change-requests$`);
const CHANGE_DECISION=new RegExp(`^/api/v1/tenants/(${UUID})/output-profile/change-requests/(${UUID})/decision$`);
const TENANT_OUTPUTS=new RegExp(`^/api/v1/tenants/(${UUID})/outputs$`);
// Field paths are configuration hints for the admin UI. A path can be absent on a particular shipment;
// the profile's required flag decides whether that absence blocks export.
export const OUTPUT_FIELD_CATALOG=Object.freeze([
 {group:'Shipment',fields:['display_reference','bill_of_lading_number','bill_of_lading_type','shipper','consignee','notify_party','vessel_name','voyage_number','port_of_loading','place_of_receipt','port_of_discharge','place_of_delivery','package_count','package_type','gross_weight','net_weight','measurement','goods_description','container_numbers']},
 {group:'Commercial invoice',fields:['invoice_number','vendor','recipient','invoice_reference','invoice_date','due_date','currency','subtotal','vat_amount','total','line_items.description','line_items.quantity','line_items.unit_price','line_items.amount']},
 {group:'Packing list',fields:['packing_list_number','total_packages','total_net_weight','total_gross_weight','packing_list_items.description','packing_list_items.quantity','packing_list_items.net_weight','packing_list_items.gross_weight']},
 {group:'Manifest and routing',fields:['manifest_number','master_bill_of_lading_number','house_bill_of_lading_number','container_numbers','country_of_origin','country_of_destination','shipping_agent_code']},
 {group:'Certificate of origin',fields:['certificate_number','country_of_origin','exporter','consignee','origin_items.description','origin_items.quantity','origin_items.hs_code']},
]);
function response(statusCode,body){return {statusCode,body};}
function drain(req){req.resume?.();}
function bearer(req){return /^Bearer\s+(.+)$/i.exec(req.headers.authorization??'')?.[1]??null;}
function status(code){if(code==='XSD_BUNDLE_INVALID'||code==='ASYCUDA_XML_SCHEMA_VALIDATION_FAILED'||code==='XSD_SCHEMA_INVALID'||code.startsWith('CSV_REQUIRED_')||code.startsWith('XML_REQUIRED_')||code.startsWith('XML_FIELD_')||code.startsWith('XML_REPEAT_'))return 422;if(code.startsWith('XSD_BUNDLE_')||code==='XSD_SCHEMA_ROOT_NOT_FOUND')return 400;if(['AUTHENTICATION_REQUIRED','AUTHENTICATION_FAILED'].includes(code))return 401;if(code.includes('PERMISSION')||code==='TENANT_ACCESS_DENIED'||code==='OUTPUT_PROFILE_CHANGE_SELF_APPROVAL_FORBIDDEN'||code==='PLATFORM_ADMIN_ACCESS_REQUIRED')return 403;if(['SHIPMENT_NOT_FOUND','OUTPUT_NOT_FOUND','CSV_OUTPUT_PROFILE_NOT_FOUND'].includes(code))return 404;if(['OUTPUT_PROFILE_PUBLICATION_REQUIRES_APPROVAL','OUTPUT_CHANGE_REASON_REQUIRED','OUTPUT_PROFILE_CHANGE_REQUEST_NOT_PENDING','OUTPUT_PROFILE_PREVIEW_REQUIRED','OUTPUT_PREVIEW_REVISION_STALE','OUTPUT_PREVIEW_TYPE_MISMATCH','CURRENT_SHIPMENT_REVISION_MISSING','OUTPUT_CHANGE_BASE_VERSION_STALE','OUTPUT_CHANGE_DRAFT_CHANGED','OUTPUT_CHANGE_DRAFT_NOT_FOUND_OR_IMMUTABLE','OUTPUT_PROFILE_APPROVAL_PERMISSION_REQUIRED','CSV_OUTPUT_PROFILE_HAS_NO_COLUMNS','SHIPMENT_NOT_APPROVED_FOR_OUTPUT','SHIPMENT_APPROVAL_NOT_FOUND','CURRENT_REVISION_NOT_VALIDATED','UNRESOLVED_VALIDATION_BLOCKERS','UNRESOLVED_SHIPMENT_CONFLICTS','VALIDATION_ISSUE_SET_EXCEEDS_SAFE_LIMIT','SHIPMENT_CONFLICT_SET_EXCEEDS_SAFE_LIMIT','SHIPMENT_REVISION_HASH_CONFLICT','SHIPMENT_ALREADY_APPROVED','ASYCUDA_XML_PROFILE_AND_UGANDA_SCHEMA_REQUIRED','XML_MAPPING_OR_XSD_NOT_CONFIGURED','OUTPUT_PROFILE_HAS_NO_PUBLISHED_OUTPUT','OUTPUT_STORAGE_IDEMPOTENCY_CONFLICT','OUTPUT_PROFILE_PROVENANCE_REQUIRED','OUTPUT_PROFILE_PROVENANCE_MISMATCH','OUTPUT_SCHEMA_PROVENANCE_MISMATCH','OUTPUT_XSD_HASH_MISMATCH','OUTPUT_PROVENANCE_UPGRADE_REQUIRED','OUTPUT_XSD_BUNDLE_HASH_MISMATCH','OUTPUT_XSD_BUNDLE_FILE_HASH_MISMATCH','OUTPUT_XSD_BUNDLE_MANIFEST_INVALID','OUTPUT_XSD_BUNDLE_STORAGE_SCOPE_INVALID','OUTPUT_XSD_BUNDLE_ROOT_MISSING','XSD_BUNDLE_STORAGE_HASH_CONFLICT'].includes(code))return 409;if(code==='OUTPUT_SIZE_LIMIT_EXCEEDED'||code==='OUTPUT_XSD_BUNDLE_SIZE_LIMIT'||code==='REQUEST_BODY_TOO_LARGE')return 413;if(code==='OUTPUT_PROFILE_NOT_FOUND'||code==='OUTPUT_PROFILE_NOT_FOUND_OR_SCOPE_MISMATCH')return 404;if(code==='OUTPUT_XSD_NOT_FOUND'||code==='XSD_SCHEMA_ROOT_NOT_FOUND')return 400;if(code==='INVALID_JSON_BODY'||code.startsWith('INVALID_'))return 400;return 503;}
export async function handleOutputApi({request,env=process.env,userClientFactory,adminClientFactory,xsdExecFileImpl}){
 const path=new URL(request.url??'/', 'http://localhost').pathname;
 const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const userFactory=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));
 const adminFactory=adminClientFactory??(async(e)=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
 let userClient,user;
 try{userClient=await userFactory(token,env);user=await authenticateReviewRequest(userClient,token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 try{
  if(PROFILE.test(path)||XSD.test(path)||XSD_BUNDLE.test(path)||PREVIEW.test(path)||CHANGE_REQUESTS.test(path)||CHANGE_DECISION.test(path)){drain(request);return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED',message:'Output profiles, schema bundles, previews and publication are managed in the private /admin workspace.'});}
  const tenantOutputsMatch=TENANT_OUTPUTS.exec(path);
  if(request.method==='GET'&&tenantOutputsMatch){
   const [,tenantId]=tenantOutputsMatch;
   await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'shipments.read'});
   const listUrl=new URL(request.url??'/', 'http://localhost');
   const page=Number(listUrl.searchParams.get('page')??'1'),pageSize=Number(listUrl.searchParams.get('page_size')??'25');
   if(!Number.isSafeInteger(page)||page<1||page>10000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>50)return response(400,{error:'INVALID_OUTPUT_LIST_PAGINATION'});
   const start=(page-1)*pageSize;
   const {data,error,count}=await userClient.from('outputs').select('id,tenant_id,shipment_id,approval_id,output_type,profile_or_template_version,generator_version,storage_bucket,sha256_hex,created_at',{count:'exact'}).eq('tenant_id',tenantId).order('created_at',{ascending:false}).order('id',{ascending:false}).range(start,start+pageSize-1);
   if(error)throw new Error('TENANT_OUTPUT_LIST_FAILED');
   const rows=data??[],shipmentIds=[...new Set(rows.map(x=>x.shipment_id).filter(Boolean))];let shipmentMap=new Map();
   if(shipmentIds.length){const {data:shipments,error:shipmentError}=await userClient.from('shipments').select('id,display_reference,state').eq('tenant_id',tenantId).in('id',shipmentIds);if(shipmentError)throw new Error('OUTPUT_SHIPMENT_LOOKUP_FAILED');shipmentMap=new Map((shipments??[]).map(x=>[x.id,x]));}
   const totalCount=Number.isSafeInteger(count)?count:null,totalPages=totalCount===null?null:Math.ceil(totalCount/pageSize);
   return response(200,{outputs:rows.map(x=>({...x,shipment:shipmentMap.get(x.shipment_id)??null})),page,page_size:pageSize,total_count:totalCount,total_pages:totalPages,has_previous:page>1,has_next:totalPages===null?rows.length===pageSize:page<totalPages});
  }
  const previewMatch=PREVIEW.exec(path);
  if(previewMatch&&request.method==='POST'){const [,tenantId]=previewMatch;if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}const raw=await readRawBody(request,16384);let body;try{body=JSON.parse(raw.toString('utf8'));}catch{return response(400,{error:'INVALID_JSON_BODY'});}if(!body||!/^[0-9a-f-]{36}$/i.test(body.profile_id??'')||!/^[0-9a-f-]{36}$/i.test(body.shipment_id??''))return response(400,{error:'INVALID_OUTPUT_PROFILE_PREVIEW'});await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'outputs.manage_profile'});const admin=await adminFactory(env);const result=await previewOutputProfile(admin,{tenantId,actorUserId:user.id,profileId:body.profile_id,shipmentId:body.shipment_id,validateXmlAgainstXsdImpl:args=>validateXmlAgainstXsd({...args,...(xsdExecFileImpl?{execFileImpl:xsdExecFileImpl}:{})})});return response(200,result);}
  let changeMatch=CHANGE_REQUESTS.exec(path);
  if(changeMatch&&request.method==='GET'){const [,tenantId]=changeMatch;const permissions=await getTenantPermissions(userClient,{tenantId,userId:user.id});if(!permissions.includes('outputs.manage_profile')&&!permissions.includes('outputs.approve_profile_change'))return response(403,{error:'PERMISSION_DENIED'});const admin=await adminFactory(env);const {data,error}=await admin.from('tenant_output_profile_change_requests').select('id,target_system,message_type,profile_key,base_profile_id,draft_profile_id,preview_run_id,reason,status,requested_by,requested_at,reviewed_by,reviewed_at,review_reason,published_profile_id,published_at').eq('tenant_id',tenantId).order('requested_at',{ascending:false}).limit(100);if(error)throw new Error('OUTPUT_PROFILE_CHANGE_REQUEST_LIST_FAILED');return response(200,{change_requests:data??[]});}
  if(changeMatch&&request.method==='POST'){const [,tenantId]=changeMatch;if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}const raw=await readRawBody(request,16384);let body;try{body=JSON.parse(raw.toString('utf8'));}catch{return response(400,{error:'INVALID_JSON_BODY'});}if(!body||!/^[0-9a-f-]{36}$/i.test(body.draft_profile_id??'')||(body.base_profile_id!=null&&!/^[0-9a-f-]{36}$/i.test(body.base_profile_id))||typeof body.reason!=='string'||body.reason.trim().length<10||body.reason.length>500)return response(400,{error:'INVALID_OUTPUT_PROFILE_CHANGE_REQUEST'});await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'outputs.manage_profile'});const admin=await adminFactory(env);const result=await invokeReviewRpc(admin,'review_submit_output_profile_change_request',{p_tenant_id:tenantId,p_actor_user_id:user.id,p_draft_profile_id:body.draft_profile_id,p_base_profile_id:body.base_profile_id??null,p_reason:body.reason.trim()});return response(201,{change_request:result});}
  const decisionMatch=CHANGE_DECISION.exec(path);
  if(decisionMatch&&request.method==='PATCH'){const [,tenantId,requestId]=decisionMatch;if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}const raw=await readRawBody(request,16384);let body;try{body=JSON.parse(raw.toString('utf8'));}catch{return response(400,{error:'INVALID_JSON_BODY'});}if(!body||!['approve','reject'].includes(body.decision)||typeof body.review_reason!=='string'||body.review_reason.trim().length<10||body.review_reason.length>500)return response(400,{error:'INVALID_OUTPUT_PROFILE_CHANGE_DECISION'});await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'outputs.approve_profile_change'});const admin=await adminFactory(env);const result=await invokeReviewRpc(admin,'review_decide_output_profile_change_request',{p_tenant_id:tenantId,p_actor_user_id:user.id,p_request_id:requestId,p_decision:body.decision,p_review_reason:body.review_reason.trim()});return response(200,{result});}
  let match=PROFILE.exec(path);
  if(request.method==='GET'&&match){const [,tenantId]=match;await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'outputs.manage_profile'});const url=new URL(request.url??'/','http://localhost');const beforeRaw=url.searchParams.get('before_version');const beforeVersion=beforeRaw===null?null:Number(beforeRaw);if(beforeRaw!==null&&(!Number.isSafeInteger(beforeVersion)||beforeVersion<1))return response(400,{error:'INVALID_PROFILE_HISTORY_CURSOR'});const admin=await adminFactory(env);const [page,shipmentResult]=await Promise.all([getTenantOutputProfiles(admin,{tenantId,limit:100,beforeVersion}),admin.from('shipments').select('id,display_reference,state,current_revision').eq('tenant_id',tenantId).limit(50)]);if(shipmentResult.error)throw new Error('OUTPUT_PREVIEW_SHIPMENT_LIST_FAILED');return response(200,{...page,preview_shipments:shipmentResult.data??[],default_csv_columns:DEFAULT_SHIPMENT_CSV_COLUMNS,field_catalog:OUTPUT_FIELD_CATALOG,profile_scopes:{csv:{message_type:'custom',target_system:'company_or_destination_identifier',profile_key:'named_export_layout'},xml:{target_system:'asycuda_world',message_types:['awmds','awbolds','sad'],profile_key:'named_schema_mapping'}}});}
  if(request.method==='PUT'&&match){if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}const raw=await readRawBody(request,1024*1024);let body;try{body=JSON.parse(raw.toString('utf8'));}catch{return response(400,{error:'INVALID_JSON_BODY'});}const [,tenantId]=match;await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'outputs.manage_profile'});if(body?.publish===true)return response(409,{error:'OUTPUT_PROFILE_PUBLICATION_REQUIRES_APPROVAL'});if(!body||typeof body.name!=='string'||!body.name.trim()||body.name.length>120||!Array.isArray(body.csv_columns)||!body.xml_mapping||typeof body.xml_mapping!=='object'||Array.isArray(body.xml_mapping)||typeof body.publish!=='boolean'||(body.profile_id!=null&&!/^[0-9a-f-]{36}$/i.test(body.profile_id))||(body.xsd_storage_object_key!=null&&typeof body.xsd_storage_object_key!=='string')||(body.xsd_bundle_manifest_object_key!=null&&typeof body.xsd_bundle_manifest_object_key!=='string'))return response(400,{error:'INVALID_OUTPUT_PROFILE'});validateCsvColumns(body.csv_columns);if(body.xml_mapping.root)validateXmlMapping(body.xml_mapping);const targetSystem=body.target_system??'generic',messageType=body.message_type??'custom',profileKey=body.profile_key??'default';if(typeof targetSystem!=='string'||! /^[a-z][a-z0-9_-]{1,39}$/.test(targetSystem)||typeof messageType!=='string'||typeof profileKey!=='string'||! /^[a-z][a-z0-9_-]{1,59}$/.test(profileKey))return response(400,{error:'INVALID_OUTPUT_PROFILE_SCOPE'});const isXml=targetSystem==='asycuda_world'||Boolean(body.xml_mapping.root)||messageType!=='custom';if(isXml){if(targetSystem!=='asycuda_world'||!['awmds','awbolds','sad'].includes(messageType)||body.csv_columns.length!==0||(body.publish&&(!body.xml_mapping.root||!body.xsd_storage_object_key))||(!body.xml_mapping.root&&(body.xsd_storage_object_key||body.xsd_bundle_manifest_object_key)))return response(400,{error:'INVALID_XML_OUTPUT_PROFILE'});}else if(messageType!=='custom'||body.csv_columns.length===0||body.xsd_storage_object_key||body.xsd_bundle_manifest_object_key)return response(400,{error:'INVALID_CSV_OUTPUT_PROFILE'});const admin=await adminFactory(env);const profile=await invokeReviewRpc(admin,'review_save_output_profile_v3',{p_tenant_id:tenantId,p_actor_user_id:user.id,p_profile_id:body.profile_id??null,p_name:body.name,p_target_system:targetSystem,p_message_type:messageType,p_profile_key:profileKey,p_csv_columns:body.csv_columns,p_xml_mapping:body.xml_mapping,p_xsd_storage_object_key:body.xsd_storage_object_key??null,p_xsd_bundle_manifest_object_key:body.xsd_bundle_manifest_object_key??null,p_publish:false});return response(200,{profile});}
  match=XSD.exec(path);
  if(request.method==='POST'&&match){const [,tenantId]=match;await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'outputs.manage_profile'});const contentType=request.headers['content-type']?.split(';')[0]?.trim().toLowerCase();if(!['application/xml','text/xml'].includes(contentType)){drain(request);return response(415,{error:'XSD_CONTENT_TYPE_REQUIRED'});}const bytes=await readRawBody(request,5*1024*1024);const textBody=bytes.toString('utf8');if(!/<(?:xs|xsd):schema\b|<schema\b[^>]*xmlns=["']http:\/\/www\.w3\.org\/2001\/XMLSchema/i.test(textBody.slice(0,20000)))return response(400,{error:'XSD_SCHEMA_ROOT_NOT_FOUND'});await validateXsdSchema({xsd:bytes});const sha256=createHash('sha256').update(bytes).digest('hex');const key=`${tenantId}/schemas/${sha256}.xsd`;const admin=await adminFactory(env);const storage=admin.storage.from('shipment-schemas');const {error}=await storage.upload(key,bytes,{contentType,upsert:false,cacheControl:'private, max-age=0'});if(error){const {data:existing,error:downloadError}=await storage.download(key);if(downloadError||!existing)throw new Error('OUTPUT_XSD_UPLOAD_FAILED');const actual=createHash('sha256').update(Buffer.from(await existing.arrayBuffer())).digest('hex');if(actual!==sha256)throw new Error('OUTPUT_XSD_HASH_CONFLICT');}return response(201,{xsd:{storage_object_key:key,sha256_hex:sha256,size_bytes:bytes.length,validated:true}});}
  match=XSD_BUNDLE.exec(path);
  if(request.method==='POST'&&match){
   const [,tenantId]=match;
   await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'outputs.manage_profile'});
   if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
   const raw=await readRawBody(request,28*1024*1024);
   let body;try{body=JSON.parse(raw.toString('utf8'));}catch{return response(400,{error:'INVALID_JSON_BODY'});}
   if(!body||typeof body.root_schema_path!=='string'||!Array.isArray(body.files)||body.files.length<1||body.files.length>50)return response(400,{error:'INVALID_XSD_BUNDLE'});
   const files=[];
   for(const item of body.files){
    if(!item||typeof item.path!=='string'||typeof item.content_base64!=='string'||item.content_base64.length>7*1024*1024||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(item.content_base64))return response(400,{error:'INVALID_XSD_BUNDLE_FILE'});
    const content=Buffer.from(item.content_base64,'base64');
    if(content.toString('base64')!==item.content_base64)return response(400,{error:'INVALID_XSD_BUNDLE_BASE64'});
    files.push({path:item.path,content});
   }
   const rootSchemaPath=normalizeSchemaPath(body.root_schema_path);
   const normalizedFiles=files.map(file=>({...file,path:normalizeSchemaPath(file.path)}));
   const validation=await validateXsdBundle({files:normalizedFiles,rootSchemaPath,...(xsdExecFileImpl?{execFileImpl:xsdExecFileImpl}:{})});
   const manifestFiles=normalizedFiles.map(file=>({path:file.path,sha256_hex:createHash('sha256').update(file.content).digest('hex'),size_bytes:file.content.length})).sort((a,b)=>a.path.localeCompare(b.path));
   const canonical=JSON.stringify({version:1,root_schema_path:rootSchemaPath,files:manifestFiles});
   const bundleSha256=createHash('sha256').update(canonical).digest('hex');
   const root=normalizedFiles.find(file=>file.path===rootSchemaPath);
   const rootSha256=createHash('sha256').update(root.content).digest('hex');
   const rootKey=`${tenantId}/schemas/${rootSha256}.xsd`;
   const manifestKey=`${tenantId}/schemas/bundles/${bundleSha256}/manifest.json`;
   const storage= (await adminFactory(env)).storage.from('shipment-schemas');
   async function putImmutable(key,bytes,contentType){
    const {error}=await storage.upload(key,bytes,{contentType,upsert:false,cacheControl:'private, max-age=0'});
    if(!error)return;
    const {data:existing,error:downloadError}=await storage.download(key);
    if(downloadError||!existing)throw new Error('XSD_BUNDLE_STORAGE_UPLOAD_FAILED');
    const existingBytes=Buffer.from(await existing.arrayBuffer());
    if(!existingBytes.equals(bytes))throw new Error('XSD_BUNDLE_STORAGE_HASH_CONFLICT');
   }
   const stored=[];
   try{
    await putImmutable(rootKey,root.content,'application/xml');stored.push(rootKey);
    for(const file of normalizedFiles){if(file.path===rootSchemaPath)continue;const key=`${tenantId}/schemas/bundles/${bundleSha256}/${file.path}`;await putImmutable(key,file.content,'application/xml');stored.push(key);}
    const manifest={version:1,tenant_id:tenantId,root_schema_path:rootSchemaPath,root_schema_sha256_hex:rootSha256,bundle_sha256_hex:bundleSha256,files:manifestFiles.map(file=>({...file,storage_object_key:file.path===rootSchemaPath?rootKey:`${tenantId}/schemas/bundles/${bundleSha256}/${file.path}`}))};
    await putImmutable(manifestKey,Buffer.from(JSON.stringify(manifest),'utf8'),'application/json');
    return response(201,{xsd_bundle:{root_schema_path:rootSchemaPath,root_storage_object_key:rootKey,manifest_storage_object_key:manifestKey,root_sha256_hex:rootSha256,bundle_sha256_hex:bundleSha256,file_count:files.length,total_bytes:validation.total_bytes,dependency_count:validation.dependency_count,validated:true}});
   }catch(error){throw error;}
  }
  match=CSV.exec(path);
  if(request.method==='POST'&&match){drain(request);const [,tenantId,shipmentId]=match;const params=new URL(request.url??'/', 'http://localhost').searchParams;const targetSystem=params.get('target_system')??'generic';const profileKey=params.get('profile_key')??'default';const admin=await adminFactory(env);const result=await generateCsvOutput(userClient,admin,{tenantId,shipmentId,userId:user.id,targetSystem,profileKey});return response(201,{output:result});}
  match=XML.exec(path);
  if(request.method==='POST'&&match){drain(request);const [,tenantId,shipmentId]=match;const params=new URL(request.url??'/', 'http://localhost').searchParams;const messageType=params.get('message_type')??'awmds';const profileKey=params.get('profile_key')??'default';const admin=await adminFactory(env);const result=await generateXmlOutput(userClient,admin,{tenantId,shipmentId,userId:user.id,messageType,profileKey});return response(201,{output:result});}
  match=LIST.exec(path);
  if(request.method==='GET'&&match){const [,tenantId,shipmentId]=match;return response(200,{outputs:await listShipmentOutputs(userClient,{tenantId,shipmentId,userId:user.id})});}
  match=DOWNLOAD.exec(path);
  if(request.method==='GET'&&match){const [,tenantId,outputId]=match;const admin=await adminFactory(env);return response(200,{download:await createOutputDownloadUrl(userClient,admin,{tenantId,outputId,userId:user.id})});}
  drain(request);return response(404,{error:'NOT_FOUND'});
 }catch(error){drain(request);const code=error.code??error.message?.split(':')[0]??'OUTPUT_OPERATION_FAILED';return response(status(code),{error:code});}
}
