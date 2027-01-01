import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileTenantMemberAccountActions, listTenantMemberAccountActions, runMemberAccountActionRecoveryBatch } from '../src/services/member-account-recovery.mjs';

const T='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const U='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const M='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const A='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const TARGET='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

class Query {
  constructor(rows){this.rows=rows;this.filters=[];}
  select(){return this;}
  eq(k,v){this.filters.push(r=>r[k]===v);return this;}
  in(k,values){this.filters.push(r=>values.includes(r[k]));return this;}
  lt(k,v){this.filters.push(r=>String(r[k]??'')<v);return this;}
  order(){return this;}
  limit(n){this.rows=this.rows.filter(r=>this.filters.every(f=>f(r))).slice(0,n);return this;}
  maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}
  then(resolve,reject){return Promise.resolve({data:this.rows.filter(r=>this.filters.every(f=>f(r))),error:null}).then(resolve,reject);}
}
function userClient(permission='users.manage'){
  return {from(table){if(table==='tenant_memberships')return new Query([{id:M,tenant_id:T,user_id:U,status:'active',tenants:{status:'active'}}]);if(table==='membership_roles')return new Query([{tenant_id:T,membership_id:M,role_id:'role'}]);if(table==='role_permissions')return new Query([{role_id:'role',permission_code:permission}]);return new Query([]);}};
}
function setup({actionType='deactivate',authBanned=false,authStep='not_started'}={}){
  const action={id:A,tenant_id:T,membership_id:M,actor_user_id:U,target_user_id:TARGET,action_type:actionType,status:'started',auth_step:authStep,recovery_status:'pending',recovery_attempt_count:0,started_at:'2026-12-12T00:00:00Z'};
  const state={banned:authBanned,steps:[],finishes:[],updates:[],rpcCalls:[]};
  const admin={
    from(table){return new Query(table==='tenant_member_account_actions'?[{id:A},action]:[]);},
    async rpc(name,args){state.rpcCalls.push({name,args});
      if(name==='platform_claim_member_account_action_recovery')return {data:{...action,lease_token:args.p_lease_token},error:null};
      if(name==='platform_record_member_account_action_step'){action.auth_step=args.p_next_step;state.steps.push(args.p_next_step);return {data:{auth_step:args.p_next_step},error:null};}
      if(name==='platform_finish_member_account_action_recovery'){state.finishes.push(args);return {data:{recovery_status:args.p_outcome==='completed'?'recovered':args.p_outcome},error:null};}
      return {data:{},error:null};
    },
    auth:{admin:{
      async getUserById(){return {data:{user:{id:TARGET,email:'employee@example.com',banned_until:state.banned?new Date(Date.now()+86400000).toISOString():null}},error:null};},
      async updateUserById(id,attrs){state.updates.push(attrs);if(Object.hasOwn(attrs,'ban_duration'))state.banned=attrs.ban_duration!=='none';return {data:{user:{id}},error:null};},
    }},
  };
  return {admin,state,action};
}

test('stale deactivation recovery verifies Auth ban before completing the operation',async()=>{
  const {admin,state}=setup({actionType:'deactivate',authBanned:false});
  const result=await reconcileTenantMemberAccountActions(userClient(),admin,{tenantId:T,actorUserId:U});
  assert.equal(result.claimed,1);assert.equal(result.outcomes.recovered,1);
  assert.deepEqual(state.steps,['ban_confirmed']);assert.equal(state.updates[0].ban_duration,'876000h');
  assert.equal(state.finishes[0].p_outcome,'completed');
});

test('stale password reset is never guessed or completed without its durable password checkpoint',async()=>{
  const {admin,state}=setup({actionType:'password_reset',authBanned:false,authStep:'not_started'});
  const result=await reconcileTenantMemberAccountActions(userClient(),admin,{tenantId:T,actorUserId:U});
  assert.equal(result.outcomes.manual_review_required,1);assert.equal(state.banned,true);
  assert.deepEqual(state.steps,['ban_confirmed']);assert.equal(state.finishes[0].p_outcome,'manual_review_required');
  assert.equal(state.finishes[0].p_error_code,'PASSWORD_RESET_REQUIRES_ADMIN_REENTRY');
  assert.equal(state.updates.some(x=>Object.hasOwn(x,'password')),false);
});

test('password reset with a recorded password checkpoint can safely finish the unban',async()=>{
  const {admin,state}=setup({actionType:'password_reset',authBanned:true,authStep:'password_updated'});
  const result=await reconcileTenantMemberAccountActions(userClient(),admin,{tenantId:T,actorUserId:U});
  assert.equal(result.outcomes.recovered,1);assert.equal(state.banned,false);
  assert.deepEqual(state.steps,['unban_confirmed']);assert.equal(state.finishes[0].p_outcome,'completed');
});

test('tenant permission is checked before reading or mutating account actions',async()=>{
  const {admin,state}=setup();
  await assert.rejects(()=>reconcileTenantMemberAccountActions(userClient('shipments.read'),admin,{tenantId:T,actorUserId:U}),/PERMISSION_DENIED/);
  assert.equal(state.rpcCalls.length,0);
});

test('account action history is tenant-filtered and labels actor and target',async()=>{
  const row={id:A,tenant_id:T,membership_id:M,actor_user_id:U,target_user_id:TARGET,action_type:'deactivate',status:'started',auth_step:'ban_confirmed',recovery_status:'pending',recovery_attempt_count:1,last_recovery_error_code:null,started_at:'2026-12-12T10:00:00Z',completed_at:null,reason:'Employee departure confirmed.'};
  const admin={from:()=>new Query([row]),auth:{admin:{getUserById:async id=>({data:{user:{email:id===U?'admin@example.com':'employee@example.com'}},error:null})}}};
  const rows=await listTenantMemberAccountActions(userClient(),admin,{tenantId:T,actorUserId:U});
  assert.equal(rows.length,1);assert.equal(rows[0].actor_email,'admin@example.com');assert.equal(rows[0].target_email,'employee@example.com');
});


test('background recovery worker discovers and processes stale actions without tenant UI credentials',async()=>{
  const {admin,state}=setup({actionType:'deactivate',authBanned:false});
  const originalRpc=admin.rpc;
  admin.rpc=async(name,args)=>{
    if(name==='platform_list_stale_member_account_actions')return {data:[{tenant_id:T,action_id:A}],error:null};
    return originalRpc(name,args);
  };
  const result=await runMemberAccountActionRecoveryBatch({adminClient:admin,workerId:'worker-phase53',limit:10});
  assert.equal(result.discovered,1);assert.equal(result.claimed,1);assert.equal(result.outcomes.recovered,1);
  assert.equal(state.banned,true);
});


test('repeated unresolved Auth failures are escalated to manual review after five recovery attempts',async()=>{
  const {admin,state,action}=setup({actionType:'deactivate',authBanned:false});
  action.recovery_attempt_count=5;
  admin.auth.admin.updateUserById=async()=>({error:{message:'Auth unavailable'}});
  const result=await reconcileTenantMemberAccountActions(userClient(),admin,{tenantId:T,actorUserId:U});
  assert.equal(result.outcomes.manual_review_required,1);
  assert.equal(state.finishes[0].p_outcome,'manual_review_required');
  assert.equal(state.finishes[0].p_error_code,'AUTH_ACCOUNT_BAN_FAILED');
});
