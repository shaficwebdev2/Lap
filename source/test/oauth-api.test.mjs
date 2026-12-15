import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handleOAuthApi } from '../src/http/oauth-api.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const USER='33333333-3333-4333-8333-333333333333';
const ENV={INTEGRATION_SECRET_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64'),GMAIL_OAUTH_CLIENT_ID:'client',GMAIL_OAUTH_CLIENT_SECRET:'secret',PUBLIC_APP_URL:'https://app.example.test',GMAIL_PUBSUB_TOPIC:'projects/demo-project/topics/logistics-mail',GMAIL_PUBSUB_AUDIENCE:'https://app.example.test/webhooks/google/gmail',GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL:'push@example.iam.gserviceaccount.com',MICROSOFT_GRAPH_NOTIFICATION_URL:'https://app.example.test/webhooks/microsoft/graph'};
function request(url,method='GET',authorization='Bearer access') { const req=Readable.from([]);req.url=url;req.method=method;req.headers={authorization};return req; }
function userClient(){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})},from(table){const rows=table==='tenant_memberships'?[{id:'membership'}]:table==='membership_roles'?[{role_id:'role'}]:table==='role_permissions'?[{permission_code:'integrations.manage'}]:[];const q={select(){return q;},eq(){return q;},in(){return q;},is(){return q;},gt(){return q;},limit(){return q;},maybeSingle:async()=>({data:rows[0]??null,error:null}),then(resolve,reject){return Promise.resolve({data:rows,error:null}).then(resolve,reject);}};return q;}};}
function adminClient(){return {from(){return {insert(row){this.row=row;return this;},select(){return this;},eq(){return this;},is(){return this;},gt(){return this;},limit(){return this;},then(resolve,reject){return Promise.resolve({data:[],error:null}).then(resolve,reject);},maybeSingle:async()=>({data:{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},error:null})};}};}

test('OAuth start endpoint requires a signed-in tenant manager and returns only the provider URL',async()=>{
 const result=await handleOAuthApi({request:request(`/api/v1/tenants/${TENANT}/integrations/oauth/gmail/start`,'POST'),env:ENV,userClientFactory:async()=>userClient(),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,200);assert.equal(new URL(result.body.authorization_url).hostname,'accounts.google.com');assert.equal(JSON.stringify(result.body).includes('client-secret'),false);
});

test('OAuth start endpoint rejects unauthenticated requests before creating provider state',async()=>{
 let adminCalled=false;const result=await handleOAuthApi({request:request(`/api/v1/tenants/${TENANT}/integrations/oauth/gmail/start`,'POST',null),env:ENV,adminClientFactory:async()=>{adminCalled=true;return adminClient();}});
 assert.equal(result.statusCode,401);assert.equal(adminCalled,false);
});

test('OAuth callback consumes provider denial and redirects without exposing provider response details',async()=>{
 let consumed=false;const admin={rpc:async(name)=>{if(name==='consume_oauth_authorization_state'){consumed=true;return {data:{id:'state',tenant_id:TENANT,actor_user_id:USER,provider:'gmail'},error:null};}return {data:null,error:null};}};
 const url='/oauth/callback/gmail?error=access_denied&state=abcdefghijklmnopqrstuvwxyz0123456789';
 const result=await handleOAuthApi({request:request(url,'GET',null),env:ENV,adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,303);assert.equal(consumed,true);const location=new URL(result.headers.location);assert.equal(location.pathname,'/review');assert.equal(location.searchParams.get('oauth'),'failed');assert.equal(location.searchParams.get('reason'),'OAUTH_PROVIDER_DENIED');
});
