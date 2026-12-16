import test from 'node:test';
import assert from 'node:assert/strict';
import { generateShipmentCsv, DEFAULT_SHIPMENT_CSV_COLUMNS } from '../src/output/csv-generator.mjs';
import { generateMappedXml } from '../src/output/xml-generator.mjs';

test('CSV output uses stable headers, RFC4180 quoting and CRLF line endings',()=>{
 const csv=generateShipmentCsv({canonicalData:{consignee:'Buyer, Ltd',shipper:'Seller "A"',container_numbers:['ABC','DEF']},displayReference:'SHP-1',columns:[{header:'Reference',field_name:'display_reference'},{header:'Consignee',field_name:'consignee'},{header:'Shipper',field_name:'shipper'},{header:'Containers',field_name:'container_numbers'}]});
 assert.equal(csv,'Reference,Consignee,Shipper,Containers\r\nSHP-1,"Buyer, Ltd","Seller ""A""",ABC; DEF\r\n');
});
test('CSV prevents spreadsheet formula injection without changing numeric negatives',()=>{
 const csv=generateShipmentCsv({canonicalData:{formula:'=HYPERLINK("https://bad")',negative:'-12.50'},columns:[{header:'Formula',field_name:'formula'},{header:'Negative amount',field_name:'negative'}]});
 assert.match(csv,/^Formula,Negative amount\r\n"'=HYPERLINK/);assert.match(csv,/,-12\.50\r\n/);
});
test('CSV requires configured mandatory values and rejects duplicate headers',()=>{
 assert.throws(()=>generateShipmentCsv({canonicalData:{},columns:[{header:'B/L',field_name:'bill_of_lading_number',required:true}]}),/CSV_REQUIRED_FIELD_MISSING/);
 assert.throws(()=>generateShipmentCsv({canonicalData:{a:1,b:2},columns:[{header:'Value',field_name:'a'},{header:'value',field_name:'b'}]}),/DUPLICATE_CSV_HEADER/);
});
test('default CSV profile is non-required so incomplete drafts remain exportable only after approval',()=>{
 assert.ok(DEFAULT_SHIPMENT_CSV_COLUMNS.length>=15);assert.equal(DEFAULT_SHIPMENT_CSV_COLUMNS.some(c=>c.required),false);
});
test('XML mapping escapes values and supports repeated detail records',()=>{
 const xml=generateMappedXml({data:{reference:'A&B',items:[{code:'X1',qty:2},{code:'X2',qty:3}]},mapping:{root:{name:'Declaration',children:[{name:'Reference',field:'reference',required:true},{name:'Items',children:[{name:'Item',repeat:'items',children:[{name:'Code',field:'code',required:true},{name:'Quantity',field:'qty',required:true}]}]}]}}});
 assert.match(xml,/<Reference>A&amp;B<\/Reference>/);assert.equal((xml.match(/<Item>/g)||[]).length,2);
});
test('XML mapping refuses missing required fields, object-as-scalar and invalid tag names',()=>{
 assert.throws(()=>generateMappedXml({data:{},mapping:{root:{name:'Root',children:[{name:'BOL',field:'bill_of_lading_number',required:true}]}}}),/XML_REQUIRED_FIELD_MISSING/);
 assert.throws(()=>generateMappedXml({data:{items:{a:1}},mapping:{root:{name:'Root',children:[{name:'Items',field:'items'}]}}}),/XML_FIELD_MUST_BE_SCALAR/);
 assert.throws(()=>generateMappedXml({data:{},mapping:{root:{name:'bad tag',children:[]}}}),/INVALID_XML_MAPPING_NODE/);
});
test('XML mapping supports namespace-qualified names and safely escaped attributes',()=>{
 const xml=generateMappedXml({data:{reference:'A&B',kind:'IM'},mapping:{root:{name:'asy:Declaration',attributes:{'xmlns:asy':'urn:asycuda'},children:[{name:'asy:Header',attributes:{type:{field:'kind',required:true}},children:[{name:'asy:Reference',field:'reference',required:true}]}]}}});
 assert.match(xml,/<asy:Declaration xmlns:asy="urn:asycuda">/);assert.match(xml,/<asy:Header type="IM">/);assert.match(xml,/<asy:Reference>A&amp;B<\/asy:Reference>/);
});
test('XML mapping validates attribute names and required attribute values',()=>{
 assert.throws(()=>generateMappedXml({data:{},mapping:{root:{name:'Root',children:[{name:'Node',attributes:{'bad name':'x'},text:'x'}]}}}),/INVALID_XML_ATTRIBUTE_NAME/);
 assert.throws(()=>generateMappedXml({data:{},mapping:{root:{name:'Root',children:[{name:'Node',attributes:{id:{field:'id',required:true}},text:'x'}]}}}),/XML_REQUIRED_ATTRIBUTE_MISSING/);
});

test('XML mapping supports safe conditional nodes for message-specific optional sections',()=>{
 const xml=generateMappedXml({data:{mode:'AWB',agent:'AG-1',house_bills:[{number:'H1'},{number:'H2'}]},mapping:{root:{name:'Manifest',children:[{name:'Agent',field:'agent',required:true},{name:'AWBDetails',when:{field:'mode',equals:'AWB'},children:[{name:'HouseBills',children:[{name:'Bill',repeat:'house_bills',children:[{name:'Number',field:'number',required:true}]}]}]},{name:'SADDetails',when:{field:'mode',equals:'SAD'},children:[{name:'Declaration',text:'not selected'}]}]}}});
 assert.match(xml,/<AWBDetails>/);assert.equal((xml.match(/<Bill>/g)||[]).length,2);assert.doesNotMatch(xml,/<SADDetails>/);
});

test('XML mapping applies only allow-listed deterministic transforms and explicit defaults',()=>{
 const xml=generateMappedXml({data:{consignee:'  acme   logistics  ',country:'ug'},mapping:{root:{name:'Manifest',children:[{name:'Consignee',field:'consignee',transform:['trim','collapse_whitespace','uppercase'],required:true},{name:'Country',field:'country',transform:'uppercase'},{name:'Mode',field:'missing_mode',default:'IM'}]}}});
 assert.match(xml,/<Consignee>ACME LOGISTICS<\/Consignee>/);assert.match(xml,/<Country>UG<\/Country>/);assert.match(xml,/<Mode>IM<\/Mode>/);
});

test('XML mapping requires declared namespace prefixes and accepts declarations inherited from ancestors',()=>{
 assert.throws(()=>generateMappedXml({data:{value:'x'},mapping:{root:{name:'asy:Manifest',children:[{name:'asy:Value',field:'value'}]}}}),/XML_UNBOUND_NAMESPACE_PREFIX:asy/);
 const xml=generateMappedXml({data:{value:'x'},mapping:{root:{name:'asy:Manifest',attributes:{'xmlns:asy':'urn:asycuda'},children:[{name:'asy:Value',field:'value'}]}}});
 assert.match(xml,/<asy:Manifest xmlns:asy="urn:asycuda"><asy:Value>x<\/asy:Value><\/asy:Manifest>/);
});

test('XML field paths cannot traverse prototype properties',()=>{
 assert.throws(()=>generateMappedXml({data:{value:'x'},mapping:{root:{name:'Root',children:[{name:'Value',field:'constructor.name'}]}}}),/INVALID_XML_FIELD_PATH/);
 assert.throws(()=>generateMappedXml({data:{value:'x'},mapping:{root:{name:'Root',children:[{name:'Value',field:'__proto__.polluted'}]}}}),/INVALID_XML_FIELD_PATH/);
});

test('XML mapping rejects unsafe transforms, malformed conditions and invalid XML code points',()=>{
 assert.throws(()=>generateMappedXml({data:{value:'x'},mapping:{root:{name:'Root',children:[{name:'Value',field:'value',transform:'eval'}]}}}),/INVALID_XML_TRANSFORM/);
 assert.throws(()=>generateMappedXml({data:{value:'x'},mapping:{root:{name:'Root',children:[{name:'Value',field:'value',when:{field:'value',equals:'x',not_equals:'y'}}]}}}),/INVALID_XML_CONDITION/);
 assert.throws(()=>generateMappedXml({data:{value:'\uD800'},mapping:{root:{name:'Root',children:[{name:'Value',field:'value'}]}}}),/XML_INVALID_CONTROL_CHARACTER/);
});

test('XML repeat conditions are evaluated against each repeated item, not the outer shipment',()=>{
 const xml=generateMappedXml({data:{items:[{kind:'container',number:'C1'},{kind:'loose',number:'L1'},{kind:'container',number:'C2'}]},mapping:{root:{name:'Manifest',children:[{name:'Containers',children:[{name:'Container',repeat:'items',when:{field:'kind',equals:'container'},children:[{name:'Number',field:'number'}]}]}]}}});
 assert.equal((xml.match(/<Container>/g)||[]).length,2);assert.match(xml,/<Number>C1<\/Number>/);assert.match(xml,/<Number>C2<\/Number>/);assert.doesNotMatch(xml,/L1/);
});

test('XML mapping does not mistake ordinary attributes beginning with xmlns for namespace declarations',()=>{
 assert.throws(()=>generateMappedXml({data:{},mapping:{root:{name:'Root',attributes:{'xmlnsfoo:bar':'x'},children:[]}}}),/XML_UNBOUND_NAMESPACE_PREFIX:xmlnsfoo/);
});
