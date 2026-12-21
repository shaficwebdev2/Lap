import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handleFormatOnboardingApi } from '../src/http/format-onboarding-api.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
function request(path,method='GET',token='access'){
 const req=Readable.from([]);req.url=path;req.method=method;req.headers={authorization:token?`Bearer ${token}`:''};return req;
}
function userClient(){return {auth:{getUser:async()=>({data:{user:{id:'33333333-3333-4333-8333-333333333333'}},error:null})}};}

test('customer-side format sample collection is denied after authentication',async()=>{
 const result=await handleFormatOnboardingApi({request:request(`/api/v1/tenants/${TENANT}/format-onboarding`),userClientFactory:async()=>userClient()});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');
});

test('customer-side format sample upload is denied before reading file bytes',async()=>{
 const result=await handleFormatOnboardingApi({request:request(`/api/v1/tenants/${TENANT}/format-onboarding/22222222-2222-4222-8222-222222222222/samples`,'POST'),userClientFactory:async()=>userClient()});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');
});
