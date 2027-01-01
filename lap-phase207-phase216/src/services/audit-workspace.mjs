import { requireTenantPermission } from './review-workspace.mjs';
import { createAuditCsv, createAuditPdf } from '../core/audit-export.mjs';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SECRET_KEY=/(password|secret|token|credential|authorization|cookie|api[_-]?key)/i;
function fail(code){const error=new Error(code);error.code=code;throw error;}
function safeMetadata(value,depth=0){
 if(depth>8)return '[DEPTH_LIMIT]';
 if(Array.isArray(value))return value.slice(0,100).map(item=>safeMetadata(item,depth+1));
 if(value&&typeof value==='object'){const result={};for(const [key,item] of Object.entries(value).slice(0,100))result[key]=SECRET_KEY.test(key)?'[REDACTED]':safeMetadata(item,depth+1);return result;}
 if(typeof value==='string')return value.length>2000?`${value.slice(0,2000)}…`:value;
 return value;
}
function parseDate(value,code,endOfDay=false){if(value==null||value==='')return null;const normalized=typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?`${value}T${endOfDay?'23:59:59.999':'00:00:00.000'}Z`:value;const d=new Date(normalized);if(!Number.isFinite(d.getTime()))fail(code);return d.toISOString();}
function filtersFrom(input={}){
 const from=parseDate(input.from,'INVALID_AUDIT_FROM_DATE'),to=parseDate(input.to,'INVALID_AUDIT_TO_DATE',true);
 if(from&&to&&from>to)fail('INVALID_AUDIT_DATE_RANGE');
 if(input.actor_user_id&&!UUID.test(input.actor_user_id))fail('INVALID_AUDIT_ACTOR_ID');
 for(const [key,max] of [['action',120],['object_type',100]])if(input[key]!=null&&(typeof input[key]!=='string'||input[key].trim().length<1||input[key].length>max))fail(`INVALID_AUDIT_${key.toUpperCase()}`);
 return {from,to,actor_user_id:input.actor_user_id??null,action:input.action?.trim()??null,object_type:input.object_type?.trim()??null};
}
function auditQuery(adminClient,tenantId,filters,{offset=0,limit=50}={}){
 let query=adminClient.from('audit_events').select('id,tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,before_hash,after_hash,request_id,correlation_id,metadata,created_at',{count:'exact'})
  .eq('tenant_id',tenantId);
 if(filters.from)query=query.gte('created_at',filters.from);
 if(filters.to)query=query.lte('created_at',filters.to);
 if(filters.actor_user_id)query=query.eq('actor_user_id',filters.actor_user_id);
 if(filters.action)query=query.ilike('action',`%${filters.action.replace(/[\\%_]/g,'\\$&')}%`);
 if(filters.object_type)query=query.eq('object_type',filters.object_type);
 return query.order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+limit-1);
}
async function addActorEmails(adminClient,rows){
 const ids=[...new Set(rows.map(row=>row.actor_user_id).filter(Boolean))];const emails=new Map();
 for(let i=0;i<ids.length;i+=20){const batch=ids.slice(i,i+20);const resolved=await Promise.all(batch.map(async id=>{const {data,error}=await adminClient.auth.admin.getUserById(id);return [id,error?null:(data?.user?.email??null)];}));for(const [id,email] of resolved)emails.set(id,email);}
 return rows.map(row=>({...row,actor_email:emails.get(row.actor_user_id)??null,metadata:safeMetadata(row.metadata??{})}));
}
async function recordAuditAccess(adminClient,{tenantId,actorUserId,action,filters,count,format=null}){
 const {data,error}=await adminClient.rpc('review_record_audit_access',{p_tenant_id:tenantId,p_actor_user_id:actorUserId,p_action:action,p_filters:filters,p_result_count:count,p_export_format:format});
 if(error)fail('AUDIT_ACCESS_LOG_FAILED');return data;
}
export async function searchCompanyAudit(userClient,adminClient,{tenantId,actorUserId,filters={},page=1,pageSize=50}){
 await requireTenantPermission(userClient,{tenantId,userId:actorUserId,permission:'audit.read'});
 const normalized=filtersFrom(filters);
 if(!Number.isInteger(page)||page<1||page>100||!Number.isInteger(pageSize)||pageSize<1||pageSize>100)fail('INVALID_AUDIT_PAGE');
 const offset=(page-1)*pageSize;const {data,error,count}=await auditQuery(adminClient,tenantId,normalized,{offset,limit:pageSize});
 if(error)fail('AUDIT_SEARCH_FAILED');
 const rows=await addActorEmails(adminClient,data??[]);
 await recordAuditAccess(adminClient,{tenantId,actorUserId,action:'search',filters:{...normalized,page,page_size:pageSize},count:rows.length});
 return {events:rows,total_count:count??rows.length,page,page_size:pageSize,has_more:offset+rows.length<(count??rows.length)};
}
export async function exportCompanyAudit(userClient,adminClient,{tenantId,actorUserId,filters={},format='csv',tenantName='Company audit history'}){
 await requireTenantPermission(userClient,{tenantId,userId:actorUserId,permission:'audit.read'});
 if(!['csv','pdf'].includes(format))fail('INVALID_AUDIT_EXPORT_FORMAT');
 const normalized=filtersFrom(filters);const {data,error,count}=await auditQuery(adminClient,tenantId,normalized,{offset:0,limit:5000});
 if(error)fail('AUDIT_EXPORT_QUERY_FAILED');
 if((count??(data??[]).length)>5000)fail('AUDIT_EXPORT_LIMIT_EXCEEDED');
 const rows=await addActorEmails(adminClient,data??[]);
 await recordAuditAccess(adminClient,{tenantId,actorUserId,action:'export',filters:normalized,count:rows.length,format});
 const generatedAt=new Date().toISOString();
 if(format==='csv')return {filename:`company-audit-${generatedAt.slice(0,10)}.csv`,mime_type:'text/csv; charset=utf-8',content_base64:Buffer.from(createAuditCsv(rows),'utf8').toString('base64'),record_count:rows.length};
 const pdf=createAuditPdf(rows,{tenantName,generatedAt});
 return {filename:`company-audit-${generatedAt.slice(0,10)}.pdf`,mime_type:'application/pdf',content_base64:pdf.toString('base64'),record_count:rows.length};
}
