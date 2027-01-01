import test from 'node:test';
import assert from 'node:assert/strict';
import { requireTenantPermission } from '../src/services/review-workspace.mjs';
import { authorizeManualUpload } from '../src/services/manual-upload.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const USER='33333333-3333-4333-8333-333333333333';
function client(status){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})},from:()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'membership-id',tenant_id:TENANT,tenants:{status}},error:null})})};}

test('suspended tenant membership cannot authorize a protected API operation',async()=>{
 await assert.rejects(()=>requireTenantPermission(client('suspended'),{tenantId:TENANT,userId:USER,permission:'shipments.read'}),e=>e.code==='TENANT_SUSPENDED');
});
test('active tenant membership proceeds to permission checks',async()=>{
 const c=client('active');c.from=()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'membership-id',tenants:{status:'active'}},error:null}),limit:async()=>({data:[],error:null})});
 await assert.rejects(()=>requireTenantPermission(c,{tenantId:TENANT,userId:USER,permission:'shipments.read'}),e=>e.code==='PERMISSION_DENIED');
});
test('manual uploads are rejected for suspended tenants before reading file bytes',async()=>{
 await assert.rejects(()=>authorizeManualUpload({userClient:client('suspended'),accessToken:'token',tenantId:TENANT}),e=>e.message==='TENANT_SUSPENDED');
});

test('initial company administrator must change the one-time password before tenant operations',async()=>{
 const c=client('active');c.from=()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'membership-id',must_change_password:true,tenants:{status:'active'}},error:null})});
 await assert.rejects(()=>requireTenantPermission(c,{tenantId:TENANT,userId:USER,permission:'shipments.read'}),e=>e.code==='PASSWORD_CHANGE_REQUIRED');
});
