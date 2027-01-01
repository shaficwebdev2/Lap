import test from 'node:test';
import assert from 'node:assert/strict';
import { runEmailSubscriptionMaintenance } from '../src/services/email-subscription-maintenance.mjs';
import { decryptIntegrationCredentials } from '../src/infra/integration-credentials.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const KEY=Buffer.alloc(32,9).toString('base64');
const ENV={INTEGRATION_SECRET_ENCRYPTION_KEY:KEY,GMAIL_PUBSUB_TOPIC:'projects/demo/topics/mail',MICROSOFT_GRAPH_NOTIFICATION_URL:'https://app.example.test/webhooks/microsoft/graph'};
const integrations=[
 {id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',tenant_id:TENANT,provider:'gmail',status:'active',secret_ref:'supabase-encrypted:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',graph_subscription_id:null,graph_subscription_expires_at:null},
 {id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',tenant_id:TENANT,provider:'microsoft_graph',status:'active',secret_ref:'supabase-encrypted:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',graph_subscription_id:'sub-12345678',graph_subscription_expires_at:new Date(Date.now()-1000).toISOString()},
];
class Query {
 constructor(rows=[]){this.rows=rows;this.values=null;}
 select(){return this;} eq(){return this;} in(){return this;} order(){return this;} range(){return this;}
 update(values){this.values=values;return this;} upsert(values){this.values=values;return Promise.resolve({error:null});}
 then(resolve,reject){return Promise.resolve({data:this.rows,error:null}).then(resolve,reject);}
}

test('subscription maintenance renews Gmail watch and Graph subscription under per-integration leases',async()=>{
 const credentialRows=new Map();const integrationUpdates=[];const rpcCalls=[];
 const admin={from(table){if(table==='integrations'){const q=new Query(integrations);const originalUpdate=q.update.bind(q);q.update=(values)=>{integrationUpdates.push(values);return originalUpdate(values);};return q;}if(table==='integration_credentials'){const q=new Query();q.upsert=async(values)=>{credentialRows.set(values.integration_id,values);return {error:null};};return q;}return new Query();},async rpc(name,args){rpcCalls.push({name,args});return {data:true,error:null};}};
 const credentials={
  [integrations[0].id]:{accessToken:'gmail-token',refreshToken:'gmail-refresh',expiresAt:new Date(Date.now()+3600000).toISOString(),historyId:'100',gmailWatchExpiresAt:new Date(Date.now()-1000).toISOString()},
  [integrations[1].id]:{accessToken:'graph-token',refreshToken:'graph-refresh',expiresAt:new Date(Date.now()+3600000).toISOString(),clientState:'existing-client-state'},
 };
 const fetchImpl=async(url,options)=>{
  if(String(url)==='https://gmail.googleapis.com/gmail/v1/users/me/watch')return new Response(JSON.stringify({historyId:'200',expiration:String(Date.now()+6*86400*1000)}),{status:200,headers:{'content-type':'application/json'}});
  if(String(url)==='https://graph.microsoft.com/v1.0/subscriptions/sub-12345678')return new Response(JSON.stringify({id:'sub-12345678',expirationDateTime:new Date(Date.now()+60*60*60*1000).toISOString()}),{status:200,headers:{'content-type':'application/json'}});
  throw new Error(`unexpected provider URL ${url}`);
 };
 const result=await runEmailSubscriptionMaintenance({adminClient:admin,workerId:'worker-1',resolveIntegrationCredentials:async(_ref,_provider,tenantId)=>{assert.equal(tenantId,TENANT);return credentials[_ref.split(':')[1]];},env:ENV,fetchImpl});
 assert.equal(result.scanned,2);assert.equal(result.renewed,2);assert.equal(result.failed,0);
 assert.ok(rpcCalls.filter(x=>x.name==='claim_integration_credential_refresh').length===2);assert.ok(rpcCalls.filter(x=>x.name==='release_integration_credential_refresh').length===2);
 const gmailSaved=decryptIntegrationCredentials({tenantId:TENANT,integrationId:integrations[0].id,encrypted:credentialRows.get(integrations[0].id),env:ENV});
 assert.equal(gmailSaved.historyId,'100');assert.ok(Date.parse(gmailSaved.gmailWatchExpiresAt)>Date.now());
 assert.ok(integrationUpdates.some(x=>x.graph_subscription_id==='sub-12345678'));
});

test('subscription maintenance exposes a rotating offset when a full page is returned',async()=>{
 const rows=Array.from({length:100},(_,index)=>({id:`integration-${index}`,tenant_id:TENANT,provider:'gmail',status:'active',secret_ref:`supabase-encrypted:integration-${index}`,graph_subscription_id:null,graph_subscription_expires_at:null}));
 const admin={from(){const q=new Query(rows);return q;},rpc:async()=>({data:true,error:null})};
 const result=await runEmailSubscriptionMaintenance({adminClient:admin,workerId:'worker-page',resolveIntegrationCredentials:async()=>({accessToken:'token',historyId:'1',gmailWatchExpiresAt:new Date(Date.now()+5*86400*1000).toISOString()}),limit:100,offset:100});
 assert.equal(result.scanned,100);assert.equal(result.renewed,0);assert.equal(result.nextOffset,200);
});
