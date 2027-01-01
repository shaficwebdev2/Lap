import test from 'node:test';
import assert from 'node:assert/strict';
import { runNotificationOutboxBatch } from '../src/services/notification-outbox-worker.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const SHIPMENT='22222222-2222-4222-8222-222222222222';
const EVENT='33333333-3333-4333-8333-333333333333';
const LEASE='44444444-4444-4444-8444-444444444444';
const INTEGRATION='55555555-5555-4555-8555-555555555555';
function event(overrides={}){return {event_id:EVENT,tenant_id:TENANT,integration_id:INTEGRATION,event_type:'shipment.missing_information_requested',payload:{shipment_id:SHIPMENT,reason:'Provide the commercial invoice'},correlation_id:'corr-123',lease_token:LEASE,publish_attempts:1,channel:'email',provider:'gmail',recipient:'ops@example.com',...overrides};}
function adminClient(claimed=[event()]){const calls=[];const admin={calls,async rpc(name,args){calls.push({name,args});if(name==='claim_notification_outbox')return {data:claimed,error:null};if(name==='complete_notification_outbox')return {data:true,error:null};if(name==='fail_notification_outbox')return {data:'retry_wait',error:null};return {data:null,error:null};},from(table){const q={select(){return q;},eq(){return q;},maybeSingle:async()=>({data:table==='integrations'?{id:INTEGRATION,tenant_id:TENANT,provider:'gmail',channel:'email',status:'active',secret_ref:`supabase-encrypted:${INTEGRATION}`}:{display_reference:'SHP-001'},error:null})};return q;}};return admin;}

test('notification outbox sends a missing-information email and completes the leased event',async()=>{
 const admin=adminClient();let sent;
 const result=await runNotificationOutboxBatch({adminClient:admin,workerId:'worker-1',resolveIntegrationCredentials:async()=>({accessToken:'token',scope:'https://www.googleapis.com/auth/gmail.send'}),fetchImpl:async(url,options)=>{sent={url:String(url),body:JSON.parse(options.body)};return new Response(JSON.stringify({id:'gmail-message-id'}),{status:200,headers:{'content-type':'application/json'}});}});
 assert.equal(result.claimed,1);assert.equal(result.delivered,1);assert.equal(result.failed,0);assert.equal(sent.url,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
 assert.equal(admin.calls.find(x=>x.name==='complete_notification_outbox').args.p_event_id,EVENT);
});

test('notification outbox fails closed when provider lacks send scope and schedules retry',async()=>{
 const admin=adminClient();let sendCalled=false;
 const result=await runNotificationOutboxBatch({adminClient:admin,workerId:'worker-1',resolveIntegrationCredentials:async()=>({accessToken:'token',scope:'gmail.readonly'}),fetchImpl:async()=>{sendCalled=true;throw new Error('must not send');}});
 assert.equal(result.delivered,0);assert.equal(result.failed,1);assert.equal(sendCalled,false);
 const failure=admin.calls.find(x=>x.name==='fail_notification_outbox');assert.equal(failure.args.p_error_code,'GMAIL_SEND_SCOPE_REQUIRED');assert.ok(failure.args.p_retry_seconds>=30);
});

test('notification outbox does nothing when no enabled route has any queued events',async()=>{
 const admin=adminClient([]);const result=await runNotificationOutboxBatch({adminClient:admin,workerId:'worker-1',resolveIntegrationCredentials:async()=>{throw new Error('must not resolve');}});
 assert.deepEqual(result,{claimed:0,delivered:0,failed:0,results:[]});
});
