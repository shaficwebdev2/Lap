import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { handleReconciliationApi } from '../src/http/reconciliation-api.mjs';

const T='11111111-1111-4111-8111-111111111111';
const U='33333333-3333-4333-8333-333333333333';
const P='99999999-9999-4999-8999-999999999999';
function userClient(permission){return {auth:{getUser:async()=>({data:{user:{id:U}},error:null})},from:table=>({select(){return this;},eq(){return this;},in(){return this;},limit(){return this;},maybeSingle:async()=>({data:{id:'membership',tenants:{status:'active'}},error:null}),then:resolve=>Promise.resolve({data:table==='membership_roles'?[{role_id:'role'}]:table==='role_permissions'?[{permission_code:permission}]:[],error:null}).then(resolve)})};}
function req(path,body){const stream=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);stream.url=path;stream.method='POST';stream.headers={authorization:'Bearer token',...(body===undefined?{}:{'content-type':'application/json'})};return stream;}

test('reject endpoint requires a reason and calls the reasoned lifecycle RPC',async()=>{
 let call;const result=await handleReconciliationApi({request:req(`/api/v1/tenants/${T}/reconciliation/proposals/${P}/reject`,{reason:'Documents do not belong to the same shipment.'}),userClientFactory:async()=>userClient('reconciliation.accept'),adminClientFactory:async()=>({rpc:async(name,args)=>{call={name,args};return {data:{status:'rejected',lifecycle_version:2},error:null};}})});
 assert.equal(result.statusCode,200);assert.equal(call.name,'review_reject_reconciliation_proposal');assert.equal(call.args.p_reason,'Documents do not belong to the same shipment.');assert.equal(call.args.p_actor_user_id,U);
});

test('reopen endpoint requires a reason and calls the guarded reopen RPC',async()=>{
 let call;const result=await handleReconciliationApi({request:req(`/api/v1/tenants/${T}/reconciliation/proposals/${P}/reopen`,{reason:'New supporting document has now been received.'}),userClientFactory:async()=>userClient('reconciliation.accept'),adminClientFactory:async()=>({rpc:async(name,args)=>{call={name,args};return {data:{status:'pending_review',lifecycle_version:3},error:null};}})});
 assert.equal(result.statusCode,200);assert.equal(call.name,'review_reopen_reconciliation_proposal');assert.equal(call.args.p_reason,'New supporting document has now been received.');
});

test('reject and reopen endpoints reject short reasons before database mutation',async()=>{
 const factory=async()=>userClient('reconciliation.accept');
 const reject=await handleReconciliationApi({request:req(`/api/v1/tenants/${T}/reconciliation/proposals/${P}/reject`,{reason:'no'}),userClientFactory:factory,adminClientFactory:async()=>{throw new Error('must not create admin client');}});
 const reopen=await handleReconciliationApi({request:req(`/api/v1/tenants/${T}/reconciliation/proposals/${P}/reopen`,{reason:'no'}),userClientFactory:factory,adminClientFactory:async()=>{throw new Error('must not create admin client');}});
 assert.equal(reject.statusCode,400);assert.equal(reject.body.error,'RECONCILIATION_REJECTION_REASON_REQUIRED');
 assert.equal(reopen.statusCode,400);assert.equal(reopen.body.error,'RECONCILIATION_REOPEN_REASON_REQUIRED');
});

test('Phase 58 migration enforces immutable lifecycle history and legal state transitions',async()=>{
 const sql=await readFile(new URL('../supabase/migrations/20261212190251_phase_58_reconciliation_lifecycle.sql',import.meta.url),'utf8');
 assert.match(sql,/reconciliation_proposal_lifecycle_events/i);
 assert.match(sql,/before update or delete on public\.reconciliation_proposal_lifecycle_events/i);
 assert.match(sql,/RECONCILIATION_PROPOSAL_INVALID_STATE_TRANSITION/);
 assert.match(sql,/RECONCILIATION_PROPOSAL_LIFECYCLE_VERSION_CONFLICT/);
 assert.match(sql,/review_reject_reconciliation_proposal/);
 assert.match(sql,/review_reopen_reconciliation_proposal/);
 assert.match(sql,/RECONCILIATION_ACCEPTED_PROPOSAL_CANNOT_REOPEN/);
 assert.match(sql,/reconciliation_source_snapshot_is_current/);
 assert.match(sql,/pg_advisory_xact_lock/);
 assert.match(sql,/reconciliation\.proposal_rejected/);
 assert.match(sql,/reconciliation\.proposal_reopened/);
});
