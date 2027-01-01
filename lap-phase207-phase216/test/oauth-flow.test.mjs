import test from 'node:test';
import assert from 'node:assert/strict';
import { beginOAuthAuthorization, completeOAuthCallback, oauthCompletionRedirect } from '../src/services/oauth-flow.mjs';
import { decryptIntegrationCredentials } from '../src/infra/integration-credentials.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const USER='33333333-3333-4333-8333-333333333333';
const INTEGRATION='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const KEY=Buffer.alloc(32,9).toString('base64');
const ENV={INTEGRATION_SECRET_ENCRYPTION_KEY:KEY,GMAIL_OAUTH_CLIENT_ID:'google-client',GMAIL_OAUTH_CLIENT_SECRET:'google-secret',MICROSOFT_OAUTH_CLIENT_ID:'ms-client',MICROSOFT_OAUTH_CLIENT_SECRET:'ms-secret',MICROSOFT_OAUTH_TENANT_ID:'common',PUBLIC_APP_URL:'https://app.example.test',GMAIL_PUBSUB_TOPIC:'projects/demo-project/topics/logistics-mail',GMAIL_PUBSUB_AUDIENCE:'https://app.example.test/webhooks/google/gmail',GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL:'push@example.iam.gserviceaccount.com',MICROSOFT_GRAPH_NOTIFICATION_URL:'https://app.example.test/webhooks/microsoft/graph'};
class Query {
 constructor(rows=[]){this.rows=rows;this.filters=[];this.values=null;}
 select(){return this;} eq(k,v){this.filters.push([k,v]);return this;} in(k,values){this.filters.push([k,values]);return this;} is(k,v){this.filters.push([k,v]);return this;} gt(k,v){this.filters.push([k,v]);return this;} limit(){return this;}
 insert(row){this.values=row;return this;} upsert(row){this.values=row;return Promise.resolve({error:null});}
 update(values){this.values=values;return this;}
 maybeSingle(){return Promise.resolve({data:{id:this.values?.id??'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},error:null});}
 then(resolve,reject){return Promise.resolve({data:this.rows??[],error:null}).then(resolve,reject);}
}
function userClient(){return {from(table){const rows=table==='tenant_memberships'?[{id:'m'}]:table==='membership_roles'?[{role_id:'r'}]:table==='role_permissions'?[{permission_code:'integrations.manage'}]:[];const q=new Query(rows);q.rows=rows;return q;}};}
function makeAdmin(){
 const state={inserted:null,credential:null,updated:null,updates:[],rpcCalls:[]};
 const admin={state,from(table){const q=new Query();if(table==='oauth_authorization_states'){q.insert=(row)=>{state.inserted=row;return q;};q.maybeSingle=async()=>({data:{id:state.inserted.id},error:null});}if(table==='integration_credentials'){q.upsert=async(row)=>{state.credential=row;return {error:null};};}if(table==='integrations'){q.update=(values)=>{state.updated=values;state.updates.push(values);return q;};}return q;},async rpc(name,args){state.rpcCalls.push({name,args});if(name==='consume_oauth_authorization_state')return {data:{...state.inserted},error:null};if(name==='oauth_reserve_integration')return {data:{integration_id:INTEGRATION},error:null};if(name==='oauth_activate_integration')return {data:true,error:null};return {data:null,error:null};}};
 return admin;
}

test('Google OAuth start stores hashed one-time state and encrypted PKCE verifier',async()=>{
 const admin=makeAdmin();const result=await beginOAuthAuthorization(userClient(),admin,{tenantId:TENANT,userId:USER,provider:'gmail',env:ENV,now:1000});
 const url=new URL(result.authorization_url);
 assert.equal(url.origin,'https://accounts.google.com');assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 assert.match(url.searchParams.get('code_challenge'),/^[A-Za-z0-9_-]{43}$/);
 assert.equal(url.searchParams.get('access_type'),'offline');assert.match(url.searchParams.get('scope'),/gmail\.readonly/);assert.match(url.searchParams.get('scope'),/gmail\.send/);
 assert.equal(admin.state.inserted.tenant_id,TENANT);assert.equal(admin.state.inserted.actor_user_id,USER);
 assert.match(admin.state.inserted.state_hash,/^[a-f0-9]{64}$/);assert.ok(admin.state.inserted.pkce_verifier_ciphertext);
 assert.equal(JSON.stringify(admin.state.inserted).includes(url.searchParams.get('state')),false);
});

test('Microsoft OAuth start requests offline Mail.Read and binds a configured HTTPS callback',async()=>{
 const env={...ENV,MICROSOFT_OAUTH_REDIRECT_URI:'https://api.example.test/oauth/callback/microsoft_graph'};
 const admin=makeAdmin();const result=await beginOAuthAuthorization(userClient(),admin,{tenantId:TENANT,userId:USER,provider:'microsoft_graph',env});
 const url=new URL(result.authorization_url);assert.equal(url.hostname,'login.microsoftonline.com');
 assert.equal(url.searchParams.get('redirect_uri'),env.MICROSOFT_OAUTH_REDIRECT_URI);
 assert.match(url.searchParams.get('scope'),/offline_access/);assert.match(url.searchParams.get('scope'),/Mail\.Read/);assert.match(url.searchParams.get('scope'),/Mail\.Send/);
});

test('OAuth callback consumes state, decrypts PKCE, exchanges code and stores encrypted mailbox credentials',async()=>{
 const admin=makeAdmin();const started=await beginOAuthAuthorization(userClient(),admin,{tenantId:TENANT,userId:USER,provider:'gmail',env:ENV});
 const state=new URL(started.authorization_url).searchParams.get('state');const calls=[];
 const fetchImpl=async(url,options)=>{calls.push({url:String(url),options});if(String(url)==='https://oauth2.googleapis.com/token')return new Response(JSON.stringify({access_token:'access-secret',refresh_token:'refresh-secret',expires_in:3600,scope:'openid email https://www.googleapis.com/auth/gmail.readonly'}),{status:200,headers:{'content-type':'application/json'}});if(String(url)==='https://openidconnect.googleapis.com/v1/userinfo')return new Response(JSON.stringify({email:'ops@example.com',email_verified:true}),{status:200,headers:{'content-type':'application/json'}});if(String(url)==='https://gmail.googleapis.com/gmail/v1/users/me/watch')return new Response(JSON.stringify({historyId:'987654',expiration:String(Date.now()+6*86400*1000)}),{status:200,headers:{'content-type':'application/json'}});throw new Error('unexpected url');};
 const result=await completeOAuthCallback(admin,{provider:'gmail',code:'auth-code',state,env:ENV,fetchImpl,now:100000});
 assert.equal(result.integration_id,INTEGRATION);assert.equal(result.account_email,'ops@example.com');assert.equal(result.status,'active');
 assert.equal(calls.length,3);assert.match(calls[0].options.body.toString(),/code_verifier=/);const savedCredentials=decryptIntegrationCredentials({tenantId:TENANT,integrationId:INTEGRATION,encrypted:admin.state.credential,env:ENV});assert.equal(savedCredentials.historyId,'987654');assert.ok(savedCredentials.gmailWatchExpiresAt);
 assert.ok(admin.state.credential.ciphertext);assert.equal(admin.state.credential.ciphertext.includes('access-secret'),false);
 assert.deepEqual(admin.state.rpcCalls.map(x=>x.name),['consume_oauth_authorization_state','oauth_reserve_integration','oauth_activate_integration']);
});

test('OAuth provider denial consumes state before redirecting back to platform administration',async()=>{
 const admin=makeAdmin();const started=await beginOAuthAuthorization(userClient(),admin,{tenantId:TENANT,userId:USER,provider:'gmail',env:ENV});
 const state=new URL(started.authorization_url).searchParams.get('state');
 await assert.rejects(()=>completeOAuthCallback(admin,{provider:'gmail',state,providerError:'access_denied',env:ENV}),/OAUTH_PROVIDER_DENIED/);
 assert.equal(admin.state.rpcCalls[0].name,'consume_oauth_authorization_state');
 const redirect=oauthCompletionRedirect(ENV,{provider:'gmail',status:'failed',reason:'OAUTH_PROVIDER_DENIED'});
 assert.equal(new URL(redirect).pathname,'/admin');assert.equal(new URL(redirect).searchParams.get('reason'),'OAUTH_PROVIDER_DENIED');
});


test('OAuth start rate-limits repeated unconsumed authorization states per user and provider',async()=>{
 const admin=makeAdmin();admin.from=(table)=>{const q=new Query();q.then=(resolve,reject)=>Promise.resolve({data:Array.from({length:5},(_,i)=>({id:String(i)})),error:null}).then(resolve,reject);return q;};
 await assert.rejects(()=>beginOAuthAuthorization(userClient(),admin,{tenantId:TENANT,userId:USER,provider:'gmail',env:ENV}),/OAUTH_START_RATE_LIMITED/);
 assert.equal(admin.state.inserted,null);
});


test('Microsoft OAuth callback provisions a Graph message subscription and persists its secret and expiry',async()=>{
 const admin=makeAdmin();const started=await beginOAuthAuthorization(userClient(),admin,{tenantId:TENANT,userId:USER,provider:'microsoft_graph',env:ENV});
 const state=new URL(started.authorization_url).searchParams.get('state');const calls=[];
 const fetchImpl=async(url,options)=>{calls.push({url:String(url),options});if(String(url).includes('/oauth2/v2.0/token'))return new Response(JSON.stringify({access_token:'graph-access',refresh_token:'graph-refresh',expires_in:3600,scope:'openid offline_access https://graph.microsoft.com/Mail.Read'}),{status:200,headers:{'content-type':'application/json'}});if(String(url).startsWith('https://graph.microsoft.com/v1.0/me?'))return new Response(JSON.stringify({mail:'ops@microsoft.example',userPrincipalName:'ops@microsoft.example'}),{status:200,headers:{'content-type':'application/json'}});if(String(url)==='https://graph.microsoft.com/v1.0/subscriptions'){const expirationDateTime=new Date(Date.now()+60*60*60*1000).toISOString();return new Response(JSON.stringify({id:'sub-12345678',expirationDateTime}),{status:201,headers:{'content-type':'application/json'}});}throw new Error('unexpected url');};
 const result=await completeOAuthCallback(admin,{provider:'microsoft_graph',code:'ms-auth-code',state,env:ENV,fetchImpl});
 assert.equal(result.account_email,'ops@microsoft.example');assert.equal(result.push_subscription.type,'microsoft_graph_subscription');
 assert.ok(admin.state.updates.some(x=>x.graph_subscription_id==='sub-12345678'));
 const saved=decryptIntegrationCredentials({tenantId:TENANT,integrationId:INTEGRATION,encrypted:admin.state.credential,env:ENV});assert.equal(saved.clientState.length>=32,true);
 assert.equal(calls.length,3);assert.equal(calls[2].options.method,'POST');
});
