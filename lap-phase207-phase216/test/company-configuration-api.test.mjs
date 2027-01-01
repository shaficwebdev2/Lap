import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handleCompanyConfigurationApi } from '../src/http/company-configuration-api.mjs';

const T='11111111-1111-4111-8111-111111111111',U='33333333-3333-4333-8333-333333333333';
function req(path,method='GET',token='access'){
 const r=Readable.from([]);r.url=path;r.method=method;r.headers={authorization:token?`Bearer ${token}`:''};let drained=false;r.resume=()=>{drained=true;};r.wasDrained=()=>drained;return r;
}
function userClient(){return {auth:{getUser:async()=>({data:{user:{id:U}},error:null})}};}

test('legacy customer company-configuration reads are denied after authentication',async()=>{
 const request=req(`/api/v1/tenants/${T}/company-configuration`);
 const result=await handleCompanyConfigurationApi({request,userClientFactory:async()=>userClient()});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');assert.equal(request.wasDrained(),true);
});

test('legacy customer onboarding writes are denied even for company administrators',async()=>{
 const request=req(`/api/v1/tenants/${T}/onboarding/company_details`,'PATCH');
 const result=await handleCompanyConfigurationApi({request,userClientFactory:async()=>userClient()});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');
});

test('company configuration route still requires authentication',async()=>{
 const result=await handleCompanyConfigurationApi({request:req(`/api/v1/tenants/${T}/company-configuration`,'GET',null)});
 assert.equal(result.statusCode,401);assert.equal(result.body.error,'AUTHENTICATION_REQUIRED');
});
