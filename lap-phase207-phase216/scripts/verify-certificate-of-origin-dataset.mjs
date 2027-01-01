import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { extractCertificateOfOriginFields } from '../src/document-processing/certificate-of-origin-extractor.mjs';
const exec=promisify(execFile);
const root=process.env.LOGISTICS_TEST_DATASET_DIR;
if(!root) throw new Error('LOGISTICS_TEST_DATASET_DIR_REQUIRED');
const file=`${root}/11_certificates_and_permits/certificate_of_origin_cargolint.pdf`;
const {stdout}=await exec('pdftotext',['-layout',file,'-'],{maxBuffer:8*1024*1024,timeout:15000});
const result=extractCertificateOfOriginFields({pages:[{pageNumber:1,text:stdout}],ocrEngine:'poppler_pdftotext'});
const fields=Object.fromEntries(result.fields.map(x=>[x.field_name,x]));
const checks={
  classified_title:/certificate\s+of\s+origin/i.test(stdout),
  certificate_number:fields.certificate_number.value_json==='HKGCC-2026-041876',
  exporter:fields.exporter.value_json?.includes('Oceanic Trading Co., Ltd.')===true,
  consignee:fields.consignee.value_json?.includes('Atlantic Freight Solutions Inc.')===true,
  origin:fields.country_of_origin.value_json==="People's Republic of China",
  destination:fields.country_of_destination.value_json==='United States of America',
  goods_rows:fields.goods_items.value_json?.length===4,
  ambiguous_first_quantity_not_guessed:fields.goods_items.value_json?.[0]?.quantity===null,
  human_review:result.requiresHumanReview,
};
const failed=Object.entries(checks).filter(([,v])=>!v).map(([k])=>k);
console.log(JSON.stringify({file:'certificate_of_origin_cargolint.pdf',checks,goodsRows:fields.goods_items.value_json,diagnostics:result.diagnostics,passed:failed.length===0,failed},null,2));
if(failed.length) process.exitCode=1;
