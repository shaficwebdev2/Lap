import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFormatMappingProposals } from '../src/core/format-mapping-proposals.mjs';

test('CSV header exact aliases produce draft-only human approval proposals',()=>{const r=buildFormatMappingProposals({status:'analysis_ready',kind:'csv',columns:[{name:'BL Number'},{name:'Gross Weight'},{name:'Unrecognized Code'}]});assert.equal(r.status,'draft_only');assert.equal(r.proposals[0].target_field,'bill_of_lading_number');assert.equal(r.proposals[0].review_status,'human_approval_required');assert.equal(r.proposals[1].risk,'critical');assert.equal(r.proposals[2].target_field,null);assert.match(r.policy,/applied automatically/);});
test('XML namespace prefixes are ignored only for exact local-name aliases',()=>{const r=buildFormatMappingProposals({status:'analysis_ready',kind:'xml',element_paths:[{path:'Manifest/m:Consignee',occurrences:1},{path:'Manifest/m:UnknownThing',occurrences:1}]});assert.equal(r.proposals[0].target_field,'consignee');assert.equal(r.proposals[1].review_status,'unmapped');});
test('duplicate source labels proposing one canonical field are held as conflicts',()=>{const r=buildFormatMappingProposals({status:'analysis_ready',kind:'csv',columns:[{name:'BL Number'},{name:'Bill of Lading Number'}]});assert.equal(r.conflicts.length,1);assert.ok(r.proposals.every(x=>x.review_status==='conflict_requires_resolution'));});
test('unsupported or non-ready analysis never produces proposals',()=>{assert.deepEqual(buildFormatMappingProposals({status:'manual_review_required',kind:'pdf'}),{status:'not_available',proposals:[],unmapped:[]});});

test('XLSX column proposals use the same exact-alias policy as CSV',()=>{const r=buildFormatMappingProposals({status:'analysis_ready',kind:'xlsx',columns:[{name:'BL Number'},{name:'Unknown'}]});assert.equal(r.proposals[0].target_field,'bill_of_lading_number');assert.equal(r.proposals[0].source_kind,'xlsx_column');assert.equal(r.proposals[1].target_field,null);});

test('XML mappings retain full source paths and hold ambiguous duplicate targets',()=>{const r=buildFormatMappingProposals({status:'analysis_ready',kind:'xml',element_paths:[{path:'Manifest/Consignee'},{path:'Manifest/House/Consignee'}]});assert.equal(r.proposals[0].source_path,'Manifest/Consignee');assert.equal(r.proposals[0].review_status,'conflict_requires_resolution');});
