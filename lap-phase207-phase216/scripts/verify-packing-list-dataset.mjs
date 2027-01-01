import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extractPackingListFields } from '../src/document-processing/packing-list-extractor.mjs';
import { classifyDocument } from '../src/document-processing/classifier.mjs';
const root=process.env.LOGISTICS_DATASET_DIR;
if(!root) throw new Error('LOGISTICS_DATASET_DIR_REQUIRED');
const files=['04_packing_lists/packing_list_cargolint_001.pdf','04_packing_lists/packing_list_detailed_cargolint_002.pdf'];
const results=[];
for(const rel of files) {
 const path=`${root}/${rel}`; const bytes=readFileSync(path);
 const plain=execFileSync('pdftotext',['-enc','UTF-8',path,'-'],{encoding:'utf8',maxBuffer:8*1024*1024});
 const layout=execFileSync('pdftotext',['-layout','-enc','UTF-8',path,'-'],{encoding:'utf8',maxBuffer:8*1024*1024});
 const pages=[{pageNumber:1,text:plain,confidence:null}], layoutPages=[{pageNumber:1,text:layout,confidence:null}];
 const classification=classifyDocument(plain); const extracted=extractPackingListFields({pages,layoutPages,ocrEngine:'poppler_pdftotext'});
 const fields=Object.fromEntries(extracted.fields.map(f=>[f.field_name,f.value_json]));
 results.push({file:rel,bytes:bytes.length,classification:classification.type,packingNumber:fields.packing_list_number,packages:fields.total_packages,net:fields.total_net_weight,gross:fields.total_gross_weight,rows:fields.line_items?.length??0,rowNet:extracted.totals.sum_row_net_weight_kg,rowGross:extracted.totals.sum_row_gross_weight_kg,arithmetic:extracted.totals.arithmetic_status});
}
console.log(JSON.stringify(results,null,2));
if(results.some(r=>r.classification!=='packing_list')) throw new Error('PACKING_LIST_CLASSIFICATION_FAILED');
if(results[0].packingNumber!=='PL-2026-00451'||results[0].rows!==4) throw new Error('PACKING_LIST_001_BENCHMARK_MISMATCH');
if(results[1].packingNumber!=='PN-2026-0093'||results[1].rows!==4) throw new Error('PACKING_LIST_002_BENCHMARK_MISMATCH');
console.log(JSON.stringify({documents:results.length,results},null,2));
