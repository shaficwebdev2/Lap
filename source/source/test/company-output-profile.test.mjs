import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCsvOptions, validateCompanyOutputProfile, buildProfileEvidence } from '../src/core/company-output-profile.mjs';
import { generateShipmentCsv } from '../src/output/csv-generator.mjs';
import { generateMappedXml, validateXmlMapping } from '../src/output/xml-generator.mjs';
import { analyseFormatSample } from '../src/core/format-sample-analysis.mjs';

const SESSION='11111111-1111-4111-8111-111111111111';
const CSV='22222222-2222-4222-8222-222222222222';
const XML='33333333-3333-4333-8333-333333333333';
const XSD='44444444-4444-4444-8444-444444444444';

test('CSV profile options are bounded and reject unsupported delimiters, encodings and date formats',()=>{
 assert.deepEqual(validateCsvOptions({delimiter:';',line_ending:'LF',encoding:'utf-8-bom',date_format:'dd/mm/yyyy'}),{delimiter:';',line_ending:'LF',encoding:'utf-8-bom',include_header:true,quote_all:false,date_format:'dd/mm/yyyy',decimal_separator:'.',text_qualifier:'"',repeat_field:null});
 assert.throws(()=>validateCsvOptions({delimiter:'`'}),/INVALID_CSV_OPTIONS/);
 assert.throws(()=>validateCsvOptions({encoding:'utf-16'}),/INVALID_CSV_OPTIONS/);
 assert.throws(()=>validateCsvOptions({date_format:'guess'}),/INVALID_CSV_OPTIONS/);
});

test('company CSV profile requires valid session and at least one sample reference',()=>{
 const profile=validateCompanyOutputProfile({format:'csv',sessionId:SESSION,sampleIds:[CSV],csvColumns:[{header:'BL No',field_name:'bill_of_lading_number',required:false}],csvOptions:{delimiter:';'}});
 assert.equal(profile.format,'csv');assert.equal(profile.csvOptions.delimiter,';');
 assert.throws(()=>validateCompanyOutputProfile({format:'csv',sessionId:SESSION,sampleIds:[],csvColumns:[{header:'BL',field_name:'bill_of_lading_number'}]}),/OUTPUT_PROFILE_SAMPLE_EVIDENCE_REQUIRED/);
});

test('XML profile requires a declarative mapping and an XSD root object key',()=>{
 const mapping={root:{name:'Declaration',attributes:{'xmlns':'urn:test'},children:[{name:'BillNumber',field:'bill_of_lading_number',required:true}]}};
 assert.equal(validateCompanyOutputProfile({format:'xml',sessionId:SESSION,sampleIds:[XML,XSD],xmlMapping:mapping,xsdStorageObjectKey:`tenant/schemas/${'a'.repeat(64)}.xsd`}).format,'xml');
 assert.throws(()=>validateCompanyOutputProfile({format:'xml',sessionId:SESSION,sampleIds:[XML],xmlMapping:mapping}),/XML_MAPPING_OR_XSD_NOT_CONFIGURED/);
});

test('profile evidence requires every selected sample to be clean and structurally analyzed',()=>{
 const rows=[{id:CSV,session_id:SESSION,format:'csv',scan_status:'clean',analysis_status:'analysis_ready',sha256_hex:'a'.repeat(64),analysis_version:'1.1.0'}];
 assert.equal(buildProfileEvidence({sessionId:SESSION,sampleIds:[CSV],sampleRows:rows,format:'csv'}).length,1);
 assert.throws(()=>buildProfileEvidence({sessionId:SESSION,sampleIds:[CSV],sampleRows:[{...rows[0],scan_status:'pending'}],format:'csv'}),/OUTPUT_PROFILE_SAMPLE_NOT_VERIFIED/);
 assert.throws(()=>buildProfileEvidence({sessionId:SESSION,sampleIds:[XML],sampleRows:rows,format:'xml'}),/OUTPUT_PROFILE_SAMPLE_NOT_VERIFIED/);
});

test('CSV generator honours customer delimiter, line ending, BOM, date format and formula safety',()=>{
 const csv=generateShipmentCsv({canonicalData:{bill_of_lading_number:'=HYPERLINK("x")',invoice_date:'2026-12-12',goods_description:'Rice; packed'},displayReference:'S-1',columns:[{header:'BL No',field_name:'bill_of_lading_number'},{header:'Date',field_name:'invoice_date'},{header:'Goods',field_name:'goods_description'}],options:{delimiter:';',line_ending:'LF',encoding:'utf-8-bom',date_format:'dd/mm/yyyy'}});
 assert.ok(csv.startsWith('\uFEFF'));
 assert.ok(csv.includes("' =HYPERLINK")===false);
 assert.ok(csv.includes("'=HYPERLINK("));
 assert.ok(csv.includes('12/12/2026'));
 assert.ok(csv.includes('"Rice; packed"'));
 assert.ok(!csv.includes('\r\n'));
});

test('CSV generator rejects required fields missing instead of emitting blanks',()=>{
 assert.throws(()=>generateShipmentCsv({canonicalData:{},columns:[{header:'Bill',field_name:'bill_of_lading_number',required:true}]}),/CSV_REQUIRED_FIELD_MISSING/);
});

test('XML generator supports explicit code-list lookup and strict date/decimal transforms',()=>{
 const mapping={root:{name:'Declaration',attributes:{xmlns:'urn:test'},children:[
  {name:'OriginCode',field:'country_of_origin',lookup:{Uganda:'UG',Kenya:'KE'},required:true},
  {name:'Date',field:'invoice_date',transform:'date_yyyymmdd',required:true},
  {name:'Amount',field:'total',transform:'decimal_comma',required:true},
 ]}};
 const xml=generateMappedXml({data:{country_of_origin:'Uganda',invoice_date:'2026-12-12',total:'1234.50'},mapping});
 assert.match(xml,/<OriginCode>UG<\/OriginCode>/);assert.match(xml,/<Date>20261212<\/Date>/);assert.match(xml,/<Amount>1234,50<\/Amount>/);
 assert.throws(()=>generateMappedXml({data:{country_of_origin:'Tanzania',invoice_date:'2026-12-12',total:'1.20'},mapping}),/XML_CODE_LOOKUP_MISSING/);
 assert.throws(()=>generateMappedXml({data:{country_of_origin:'Uganda',invoice_date:'12-12-2026',total:'1.20'},mapping}),/XML_DATE_TRANSFORM_REQUIRES_ISO_DATE/);
});

test('XML code-list definitions are bounded and only scalar target values are accepted',()=>{
 assert.throws(()=>validateXmlMapping({root:{name:'R',children:[{name:'C',field:'country_of_origin',lookup:{Uganda:{code:'UG'}}}]}}),/INVALID_XML_CODE_LOOKUP/);
});

test('CSV structural analysis reports format hints but explicitly leaves them unapproved',()=>{
 const result=analyseFormatSample({bytes:Buffer.from('\uFEFFBL Number;Gross Weight\r\nABC;12.5\r\n'),format:'csv'});
 assert.equal(result.delimiter,';');assert.equal(result.line_ending,'CRLF');assert.equal(result.encoding,'utf-8-bom');assert.equal(result.format_hints_are_unapproved,true);
});

test('XML structural analysis captures namespace URIs and attributes without claiming field correctness',()=>{
 const result=analyseFormatSample({bytes:Buffer.from('<a:Root xmlns:a="urn:asycuda" id="1"><a:Item code="UG"/></a:Root>'),format:'xml'});
 assert.deepEqual(result.namespace_uris,['urn:asycuda']);assert.deepEqual(result.attribute_names,['code','id','xmlns:a']);assert.equal(result.analysis_scope,'structure_only_not_field_mapping');
});

test('CSV profile must preserve the exact sample header labels and order',async()=>{
 const {validateCsvColumnsAgainstSample}=await import('../src/core/company-output-profile.mjs');
 const analysis={kind:'csv',headers:['BL Number','Gross Weight'],duplicate_headers:[],inconsistent_row_count:0};
 assert.equal(validateCsvColumnsAgainstSample([{header:'BL Number',field_name:'bill_of_lading_number'},{header:'Gross Weight',field_name:'gross_weight'}],analysis,{headerConfirmed:true}),true);
 assert.throws(()=>validateCsvColumnsAgainstSample([{header:'Gross Weight',field_name:'gross_weight'},{header:'BL Number',field_name:'bill_of_lading_number'}],analysis,{headerConfirmed:true}),/CSV_PROFILE_HEADERS_DO_NOT_MATCH_SAMPLE/);
 assert.throws(()=>validateCsvColumnsAgainstSample([{header:'BL Number',field_name:'bill_of_lading_number'}],analysis,{headerConfirmed:true}),/CSV_PROFILE_HEADERS_DO_NOT_MATCH_SAMPLE/);
});

test('XML mapping must preserve sample root and exact child element order',async()=>{
 const {validateXmlMappingAgainstSample}=await import('../src/core/company-output-profile.mjs');
 const analysis={kind:'xml',root_element:'Declaration',truncated:false,child_order:[{parent_path:'Declaration',child_names:['Header','Goods']},{parent_path:'Declaration/Header',child_names:['Reference']}] ,namespace_uris:['urn:sample']};
 const mapping={root:{name:'Declaration',attributes:{xmlns:'urn:sample'},children:[{name:'Header',children:[{name:'Reference',field:'display_reference'}]},{name:'Goods',field:'goods_description'}]}};
 assert.equal(validateXmlMappingAgainstSample(mapping,analysis),true);
 assert.throws(()=>validateXmlMappingAgainstSample({...mapping,root:{...mapping.root,children:[...mapping.root.children].reverse()}},analysis),/XML_PROFILE_CHILD_ORDER_DOES_NOT_MATCH_SAMPLE/);
 assert.throws(()=>validateXmlMappingAgainstSample({root:{...mapping.root,name:'Wrong'}},analysis),/XML_PROFILE_ROOT_DOES_NOT_MATCH_SAMPLE/);
});

test('CSV and XML date formatting reject impossible calendar dates',()=>{
 assert.throws(()=>generateShipmentCsv({canonicalData:{invoice_date:'2026-02-30'},columns:[{header:'Date',field_name:'invoice_date'}],options:{date_format:'dd/mm/yyyy'}}),/CSV_DATE_INVALID/);
 const mapping={root:{name:'R',children:[{name:'Date',field:'invoice_date',transform:'date_dd_mm_yyyy'}]}};
 assert.throws(()=>generateMappedXml({data:{invoice_date:'2026-02-30'},mapping}),/XML_DATE_INVALID/);
});

test('CSV sample analysis preserves exact header text and rejects blank headers or ambiguous line endings',()=>{
 const exact=analyseFormatSample({bytes:Buffer.from(' Bill No ;Weight\nABC;1\n'),format:'csv'});
 assert.deepEqual(exact.headers,[' Bill No ','Weight']);
 assert.throws(()=>analyseFormatSample({bytes:Buffer.from('BL,,Weight\nA,B,1\n'),format:'csv'}),/FORMAT_SAMPLE_CSV_HEADER_EMPTY/);
 assert.throws(()=>analyseFormatSample({bytes:Buffer.from('BL,Weight\r\nA,1\n'),format:'csv'}),/FORMAT_SAMPLE_CSV_LINE_ENDING_AMBIGUOUS/);
});


test('CSV output supports deterministic one-row-per-item expansion for company templates',()=>{
 const csv=generateShipmentCsv({canonicalData:{bill_of_lading_number:'BL-1',line_items:[{description:'Rice',quantity:10},{description:'Beans',quantity:5}]},columns:[{header:'B/L',field_name:'bill_of_lading_number',required:true},{header:'Goods',field_name:'item.description',required:true},{header:'Qty',field_name:'item.quantity',required:true}],options:{repeat_field:'line_items',line_ending:'LF'}});
 assert.equal(csv,'B/L,Goods,Qty\nBL-1,Rice,10\nBL-1,Beans,5\n');
 assert.throws(()=>generateShipmentCsv({canonicalData:{line_items:[]},columns:[{header:'Goods',field_name:'item.description'}],options:{repeat_field:'line_items'}}),/CSV_REPEAT_FIELD_EMPTY/);
 assert.throws(()=>generateShipmentCsv({canonicalData:{line_items:{}},columns:[{header:'Goods',field_name:'item.description'}],options:{repeat_field:'line_items'}}),/CSV_REPEAT_FIELD_NOT_ARRAY/);
});

test('XML mapping can repeat scalar arrays without guessing their values',()=>{
 const mapping={root:{name:'Manifest',children:[{name:'ContainerNumber',repeat:'container_numbers',repeat_value:true,required:true}]}};
 assert.equal(generateMappedXml({data:{container_numbers:['CONT-1','CONT-2']},mapping}),'<?xml version="1.0" encoding="UTF-8"?>\n<Manifest><ContainerNumber>CONT-1</ContainerNumber><ContainerNumber>CONT-2</ContainerNumber></Manifest>\n');
 assert.throws(()=>generateMappedXml({data:{container_numbers:'CONT-1'},mapping}),/XML_REPEAT_FIELD_NOT_ARRAY/);
});

test('CSV output options must match the sample delimiter, line ending and encoding',async()=>{const {validateCsvOptionsAgainstSample}=await import('../src/core/company-output-profile.mjs');const analysis={kind:'csv',delimiter:'tab',line_ending:'LF',encoding:'utf-8-bom'};assert.equal(validateCsvOptionsAgainstSample({delimiter:'\t',line_ending:'LF',encoding:'utf-8-bom',include_header:true},analysis),true);assert.throws(()=>validateCsvOptionsAgainstSample({delimiter:',',line_ending:'LF',encoding:'utf-8-bom',include_header:true},analysis),/CSV_OPTIONS_DO_NOT_MATCH_SAMPLE/);});

test('new company profiles require explicit required-or-optional decisions for every CSV column and XML node',()=>{
 assert.throws(()=>validateCompanyOutputProfile({format:'csv',sessionId:SESSION,sampleIds:[CSV],csvColumns:[{header:'BL',field_name:'bill_of_lading_number'}]}),/CSV_REQUIREDNESS_REVIEW_REQUIRED/);
 assert.throws(()=>validateCompanyOutputProfile({format:'xml',sessionId:SESSION,sampleIds:[XML],xmlMapping:{root:{name:'R',children:[{name:'BL',field:'bill_of_lading_number'}]}},xsdStorageObjectKey:`tenant/schemas/${'a'.repeat(64)}.xsd`}),/XML_REQUIREDNESS_REVIEW_REQUIRED/);
});

test('XML mapping suggestion preserves sample structure and only inserts exact, reviewable canonical aliases',async()=>{
 const {suggestXmlMappingFromAnalysis}=await import('../src/core/company-output-profile.mjs');
 const analysis={kind:'xml',root_element:'Manifest',truncated:false,namespace_declarations:[{element_path:'Manifest',name:'xmlns',uri:'urn:test'}],child_order:[{parent_path:'Manifest',child_names:['BillNumber','Unknown'] }],mapping_proposals:{proposals:[{source_name:'Manifest/BillNumber',target_field:'bill_of_lading_number',review_status:'human_approval_required'},{source_name:'Manifest/Unknown',target_field:null,review_status:'unmapped'}]}};
 const mapping=suggestXmlMappingFromAnalysis(analysis);
 assert.equal(mapping.root.attributes.xmlns,'urn:test');assert.equal(mapping.root.children[0].field,'bill_of_lading_number');assert.equal(mapping.root.children[0].required,undefined);assert.equal(mapping.root.children[1].default,'');assert.equal(mapping.root.children[1].required,undefined);
});
