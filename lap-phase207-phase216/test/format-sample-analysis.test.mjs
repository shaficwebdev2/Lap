import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseFormatSample } from '../src/core/format-sample-analysis.mjs';
const b=s=>Buffer.from(s,'utf8');
test('CSV analysis reports header, rows, duplicate headers and observed types without proposing mappings',()=>{
 const r=analyseFormatSample({bytes:b('BL Number,Weight,BL Number\nABC,12.5,DEF\nXYZ,,GHI'),format:'csv'});
 assert.equal(r.status,'analysis_ready');assert.equal(r.column_count,3);assert.equal(r.row_count,2);assert.deepEqual(r.duplicate_headers,['bl number']);assert.equal(r.analysis_scope,'structure_only_not_field_mapping');assert.deepEqual(r.columns[1].observed_types,['number']);
});
test('CSV parser supports quoted commas, escaped quotes and CRLF',()=>{const r=analyseFormatSample({bytes:b('Name,Note\r\n"A, B","said ""hello"""\r\n'),format:'csv'});assert.equal(r.row_count,1);});
test('malformed quoted CSV is rejected',()=>assert.throws(()=>analyseFormatSample({bytes:b('A,B\n"x,y'),format:'csv'}),e=>e.code==='FORMAT_SAMPLE_CSV_MALFORMED'));
test('XML analysis rejects DTD and entity declarations',()=>assert.throws(()=>analyseFormatSample({bytes:b('<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'),format:'xml'}),e=>e.code==='FORMAT_SAMPLE_XML_DTD_FORBIDDEN'));
test('XML analysis captures root and element names without resolving entities',()=>{const r=analyseFormatSample({bytes:b('<m:Manifest xmlns:m="urn:x"><m:Bill>1</m:Bill><m:Bill>2</m:Bill></m:Manifest>'),format:'xml'});assert.equal(r.root_element,'m:Manifest');assert.deepEqual(r.namespace_prefixes,['m']);assert.equal(r.elements.find(x=>x.name==='m:Bill').occurrences,2);});
test('quarantined archives are not analyzed',()=>assert.throws(()=>analyseFormatSample({bytes:b('not relevant'),format:'csv',scanStatus:'quarantined'}),e=>e.code==='FORMAT_SAMPLE_NOT_CLEARED_FOR_ANALYSIS'));
test('unsupported binary formats are explicitly routed to manual review',()=>{const r=analyseFormatSample({bytes:Buffer.from([0,1,2]),format:'pdf'});assert.equal(r.status,'manual_review_required');});

test('CSV analysis detects semicolon delimiters without changing field values',()=>{const r=analyseFormatSample({bytes:b('BL Number;Gross Weight\nABC-1;12.5'),format:'csv'});assert.equal(r.delimiter,';');assert.equal(r.column_count,2);assert.equal(r.columns[1].observed_types[0],'number');});
test('XML analysis preserves nested element paths for review',()=>{const r=analyseFormatSample({bytes:b('<Manifest><Bill><Consignee>A</Consignee></Bill></Manifest>'),format:'xml'});assert.ok(r.element_paths.some(x=>x.path==='Manifest/Bill/Consignee'));});

test('CSV delimiter ties are held for human review instead of guessed',()=>assert.throws(()=>analyseFormatSample({bytes:b('A,B;C'),format:'csv'}),e=>e.code==='FORMAT_SAMPLE_CSV_DELIMITER_AMBIGUOUS'));
