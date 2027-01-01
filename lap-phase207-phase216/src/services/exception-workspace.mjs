import { requireTenantPermission } from './review-workspace.mjs';
function fail(code){const e=new Error(code);e.code=code;throw e;}
export async function listOperationalExceptions(userClient,{tenantId,userId,status=null,shipmentId=null,limit=50}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'shipments.read'});
 if(!Number.isInteger(limit)||limit<1||limit>100)fail('INVALID_EXCEPTION_LIMIT');
 if(status!==null&&!['open','assigned','waiting_customer','waiting_internal','resolved','closed'].includes(status))fail('INVALID_EXCEPTION_STATUS');
 let q=userClient.from('operational_exceptions').select('id,shipment_id,intake_receipt_id,document_id,exception_type,status,severity,owner_user_id,reason_code,description,due_at,created_at,updated_at,resolved_at').eq('tenant_id',tenantId).order('created_at',{ascending:false}).limit(limit);
 if(status)q=q.eq('status',status);if(shipmentId)q=q.eq('shipment_id',shipmentId);
 const {data,error}=await q;if(error)fail('EXCEPTION_QUEUE_LOAD_FAILED');return data??[];
}
export async function createOperationalException(userClient,adminClient,{tenantId,userId,exception}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'shipments.review'});
 if(!exception||typeof exception!=='object'||Array.isArray(exception))fail('INVALID_OPERATIONAL_EXCEPTION');
 const {data,error}=await adminClient.rpc('create_operational_exception',{p_tenant_id:tenantId,p_actor_user_id:userId,p_exception_type:exception.exception_type,p_severity:exception.severity,p_reason_code:exception.reason_code,p_description:exception.description,p_shipment_id:exception.shipment_id??null,p_intake_receipt_id:exception.intake_receipt_id??null,p_document_id:exception.document_id??null,p_owner_user_id:exception.owner_user_id??null,p_due_at:exception.due_at??null});
 if(error||!data)fail(error?.message?.match(/^[A-Z0-9_]+/)?.[0]??'EXCEPTION_CREATE_FAILED');return {id:data};
}
export async function transitionOperationalException(userClient,adminClient,{tenantId,userId,exceptionId,toStatus,reason,assigneeUserId=null}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'shipments.review'});
 if(typeof reason!=='string'||reason.trim().length<3||reason.length>1000)fail('EXCEPTION_REASON_REQUIRED');
 const {data,error}=await adminClient.rpc('transition_operational_exception',{p_tenant_id:tenantId,p_exception_id:exceptionId,p_actor_user_id:userId,p_to_status:toStatus,p_reason:reason.trim(),p_assignee_user_id:assigneeUserId});
 if(error||!data)fail(error?.message?.match(/^[A-Z0-9_]+/)?.[0]??'EXCEPTION_TRANSITION_FAILED');return data;
}
