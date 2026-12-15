import test from 'node:test';import assert from 'node:assert/strict';import {validateXmlAgainstXsd,validateXsdSchema} from '../src/output/xsd-validator.mjs';
test('XSD validator invokes xmllint with network disabled and returns a verified result',async()=>{let call;const result=await validateXmlAgainstXsd({xml:'<Root/>',xsd:'<xs:schema/>',execFileImpl:async(...args)=>{call=args;return {stdout:'',stderr:''};}});assert.equal(result.valid,true);assert.deepEqual(call[1].slice(0,3),['--nonet','--noout','--schema']);assert.equal(call[2].timeout,5000);});
test('XSD validator rejects oversized input before launching subprocess',async()=>{let called=false;await assert.rejects(validateXmlAgainstXsd({xml:Buffer.alloc(10*1024*1024+1),xsd:'x',execFileImpl:async()=>{called=true;}}),/XML_VALIDATION_INPUT_SIZE_INVALID/);assert.equal(called,false);});
test('XSD validation failures are converted to a bounded schema error',async()=>{await assert.rejects(validateXmlAgainstXsd({xml:'<Root/>',xsd:'<xs:schema/>',execFileImpl:async()=>{const e=new Error('schema invalid');e.stderr='schema invalid';throw e;}}),e=>e.message==='ASYCUDA_XML_SCHEMA_VALIDATION_FAILED'&&e.details.message==='schema invalid');});

test('XSD upload validation compiles schema locally with network disabled',async()=>{let args;const result=await validateXsdSchema({xsd:'<xs:schema/>',execFileImpl:async(...call)=>{args=call;return {stdout:'',stderr:''};}});assert.equal(result.valid,true);assert.deepEqual(args[1].slice(0,2),['--nonet','--noout']);});

import { prepareXsdBundle, validateXsdBundle, normalizeSchemaPath } from '../src/output/xsd-validator.mjs';

test('XSD bundle accepts nested local includes and writes the declared root path', async () => {
  let args;
  const files = [
    { path: 'schemas/root.xsd', content: '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:include schemaLocation="common/types.xsd"/></xs:schema>' },
    { path: 'schemas/common/types.xsd', content: '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>' },
  ];
  const result = await validateXsdBundle({ files, rootSchemaPath: 'schemas/root.xsd', execFileImpl: async (...call) => { args = call; return {}; } });
  assert.equal(result.valid, true);
  assert.equal(result.schema_file_count, 2);
  assert.equal(result.dependency_count, 1);
  assert.equal(args[1][0], '--nonet');
  assert.match(args[1][2], /schemas[\\/]root\.xsd$/);
});

test('XSD bundle rejects missing imports before invoking xmllint', async () => {
  let called = false;
  assert.throws(() => prepareXsdBundle({ rootSchemaPath: 'root.xsd', files: [{ path: 'root.xsd', content: '<xs:schema schemaLocation="missing.xsd"/>' }] }), /XSD_BUNDLE_DEPENDENCY_MISSING/);
  await assert.rejects(validateXsdBundle({ rootSchemaPath: 'root.xsd', files: [{ path: 'root.xsd', content: '<xs:schema schemaLocation="missing.xsd"/>' }], execFileImpl: async () => { called = true; } }), /XSD_BUNDLE_DEPENDENCY_MISSING/);
  assert.equal(called, false);
});

test('XSD bundle rejects path traversal, remote imports, DTDs and duplicate paths', () => {
  assert.throws(() => normalizeSchemaPath('../escape.xsd'), /XSD_BUNDLE_PATH_TRAVERSAL/);
  assert.throws(() => normalizeSchemaPath('/etc/schema.xsd'), /XSD_BUNDLE_PATH_MUST_BE_LOCAL/);
  assert.throws(() => prepareXsdBundle({ rootSchemaPath: 'root.xsd', files: [{ path: 'root.xsd', content: '<xs:schema schemaLocation="https://example.com/a.xsd"/>' }] }), /XSD_BUNDLE_EXTERNAL_REFERENCE_FORBIDDEN/);
  assert.throws(() => prepareXsdBundle({ rootSchemaPath: 'root.xsd', files: [{ path: 'root.xsd', content: '<!DOCTYPE x [<!ENTITY e "x">]><xs:schema/>' }] }), /XSD_BUNDLE_DTD_FORBIDDEN/);
  assert.throws(() => prepareXsdBundle({ rootSchemaPath: 'root.xsd', files: [{ path: 'root.xsd', content: '<xs:schema/>' }, { path: 'root.xsd', content: '<xs:schema/>' }] }), /XSD_BUNDLE_DUPLICATE_PATH/);
});

test('XSD bundle enforces per-file, total byte and file-count limits', () => {
  assert.throws(() => prepareXsdBundle({ rootSchemaPath: 'root.xsd', files: [{ path: 'root.xsd', content: Buffer.alloc(5 * 1024 * 1024 + 1) }] }), /XSD_BUNDLE_FILE_SIZE_INVALID/);
  assert.throws(() => prepareXsdBundle({ rootSchemaPath: 'root.xsd', files: Array.from({ length: 51 }, (_, i) => ({ path: `x${i}.xsd`, content: '<xs:schema/>' })) }), /XSD_BUNDLE_FILE_COUNT_INVALID/);
});

test('XSD bundle enforces the aggregate 20 MiB limit', () => {
  const files = Array.from({ length: 5 }, (_, i) => ({ path: `part${i}.xsd`, content: Buffer.alloc(4 * 1024 * 1024 + 1) }));
  assert.throws(() => prepareXsdBundle({ rootSchemaPath: 'part0.xsd', files }), /XSD_BUNDLE_TOTAL_SIZE_INVALID/);
});


test('XSD bundle rejects xml:base rebasing even when schemaLocation looks relative',async()=>{
 const files=[{path:'schema.xsd',content:Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xml:base="file:///etc/"><xs:include schemaLocation="common.xsd"/></xs:schema>')},{path:'common.xsd',content:Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>')}];
 await assert.rejects(()=>validateXsdBundle({files,rootSchemaPath:'schema.xsd',execFileImpl:async()=>{throw new Error('must not execute');}}),/XSD_BUNDLE_XML_BASE_FORBIDDEN/);
});
