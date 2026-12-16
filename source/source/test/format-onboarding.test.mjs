import test from 'node:test';
import assert from 'node:assert/strict';
import { createFormatSampleStorageKey } from '../src/core/format-sample-storage-key.mjs';
import { handleFormatOnboardingApi } from '../src/http/format-onboarding-api.mjs';

const tenant='11111111-1111-4111-8111-111111111111';
const sample='22222222-2222-4222-8222-222222222222';
test('format sample storage key is tenant-scoped, content-addressed and extension allowlisted',()=>{
 const key=createFormatSampleStorageKey({tenantId:tenant,sampleId:sample,sha256Hex:'a'.repeat(64),extension:'.CSV'});
 assert.equal(key,`${tenant}/format-onboarding/${sample}/${'a'.repeat(64)}.csv`);
 assert.throws(()=>createFormatSampleStorageKey({tenantId:'bad',sampleId:sample,sha256Hex:'a'.repeat(64),extension:'csv'}),/ID_INVALID/);
 assert.throws(()=>createFormatSampleStorageKey({tenantId:tenant,sampleId:sample,sha256Hex:'a'.repeat(64),extension:'exe'}),/EXTENSION_INVALID/);
});
test('format onboarding API rejects missing bearer token before accessing storage or database',async()=>{
 const result=await handleFormatOnboardingApi({request:{url:`/api/v1/tenants/${tenant}/format-onboarding`,method:'GET',headers:{},resume(){}}});
 assert.equal(result.statusCode,401);assert.equal(result.body.error,'AUTHENTICATION_REQUIRED');
});
test('format onboarding API rejects paths outside tenant format scope',async()=>{
 const result=await handleFormatOnboardingApi({request:{url:'/api/v1/format-onboarding',method:'GET',headers:{},resume(){}}});
 assert.equal(result.statusCode,404);
});
