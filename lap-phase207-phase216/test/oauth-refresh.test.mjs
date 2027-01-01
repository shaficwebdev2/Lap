import test from 'node:test';import assert from 'node:assert/strict';
import {createIntegrationCredentialResolver,encryptIntegrationCredentials,decryptIntegrationCredentials,refreshOAuthAccessToken} from '../src/infra/integration-credentials.mjs';
const tenantId='11111111-1111-4111-8111-111111111111';const integrationId='22222222-2222-4222-8222-222222222222';
const env={INTEGRATION_SECRET_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64'),GMAIL_OAUTH_CLIENT_ID:'gmail-client',GMAIL_OAUTH_CLIENT_SECRET:'gmail-secret',MICROSOFT_OAUTH_CLIENT_ID:'ms-client',MICROSOFT_OAUTH_CLIENT_SECRET:'ms-secret'};
function response(payload,status=200){const text=JSON.stringify(payload);return {ok:status>=200&&status<300,status,headers:{get:()=>String(Buffer.byteLength(text))},text:async()=>text};}

test('Google refresh uses fixed token endpoint and preserves rotated refresh token when provider omits one',async()=>{
 let call;const result=await refreshOAuthAccessToken({provider:'gmail',credentials:{accessToken:'old',refreshToken:'refresh-old',scope:'gmail.readonly'},env,now:1000000,fetchImpl:async(url,options)=>{call={url,options};return response({access_token:'new',expires_in:3600,token_type:'Bearer'});}});
 assert.equal(call.url,'https://oauth2.googleapis.com/token');assert.equal(new URLSearchParams(call.options.body).get('grant_type'),'refresh_token');assert.equal(new URLSearchParams(call.options.body).get('client_secret'),'gmail-secret');assert.equal(result.accessToken,'new');assert.equal(result.refreshToken,'refresh-old');assert.equal(Date.parse(result.expiresAt),1000000+3600*1000-30000);
});
test('Microsoft refresh accepts a rotated refresh token and uses a validated tenant authority',async()=>{
 let call;const result=await refreshOAuthAccessToken({provider:'microsoft_graph',credentials:{refreshToken:'old-refresh',tenantId:'contoso.onmicrosoft.com',scope:'offline_access Mail.Read'},env,now:2000000,fetchImpl:async(url,options)=>{call={url,options};return response({access_token:'graph-new',refresh_token:'graph-rotated',expires_in:1800,scope:'Mail.Read'});}});
 assert.equal(call.url,'https://login.microsoftonline.com/contoso.onmicrosoft.com/oauth2/v2.0/token');assert.equal(result.refreshToken,'graph-rotated');assert.equal(result.accessToken,'graph-new');
});
test('refresh rejects missing tokens, invalid tenant IDs and revoked refresh grants',async()=>{
 await assert.rejects(refreshOAuthAccessToken({provider:'gmail',credentials:{},env}),/INTEGRATION_REFRESH_TOKEN_MISSING/);
 await assert.rejects(refreshOAuthAccessToken({provider:'microsoft_graph',credentials:{refreshToken:'x',tenantId:'bad/tenant'},env}),/MICROSOFT_OAUTH_TENANT_INVALID/);
 await assert.rejects(refreshOAuthAccessToken({provider:'gmail',credentials:{refreshToken:'x'},env,fetchImpl:async()=>response({error:'invalid_grant'},400)}),/INTEGRATION_REAUTH_REQUIRED/);
});
test('credential resolver serializes concurrent refresh and persists encrypted rotated credentials',async()=>{
 const initial=encryptIntegrationCredentials({tenantId,integrationId,credentials:{accessToken:'old-access',refreshToken:'old-refresh',expiresAt:new Date(Date.now()-60000).toISOString()},env});let saved=null;let claimed=0,released=0;
 const admin={from(table){return {select(){return this;},eq(){return this;},single:async()=>({data:{tenant_id:tenantId,integration_id:integrationId,...(saved??initial)},error:null}),upsert:async(row)=>{saved=row;return {error:null};},update(){return this;}};},rpc:async(name)=>{if(name==='claim_integration_credential_refresh'){claimed++;return {data:true,error:null};}if(name==='release_integration_credential_refresh'){released++;return {data:true,error:null};}return {data:null,error:null};}};
 const resolver=createIntegrationCredentialResolver({adminClient:admin,env,fetchImpl:async()=>response({access_token:'new-access',refresh_token:'new-refresh',expires_in:3600})});
 const result=await resolver(`supabase-encrypted:${integrationId}`,'gmail',tenantId);
 assert.equal(result.accessToken,'new-access');assert.equal(result.refreshToken,'new-refresh');assert.equal(claimed,1);assert.equal(released,1);assert.ok(saved?.ciphertext);
 const decrypted=decryptIntegrationCredentials({tenantId,integrationId,encrypted:saved,env});assert.equal(decrypted.accessToken,'new-access');
});
