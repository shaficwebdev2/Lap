function readPath(data,path){if(typeof path!=='string'||!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){0,7}$/i.test(path))throw new Error('INVALID_OUTPUT_FIELD_PATH');return path.split('.').reduce((v,k)=>v&&typeof v==='object'?v[k]:undefined,data);}
function scalar(value){if(value===null||value===undefined)return '';if(typeof value==='string'||typeof value==='number'||typeof value==='boolean')return String(value);if(Array.isArray(value))return value.map(x=>typeof x==='object'&&x!==null?JSON.stringify(x):String(x??'')).join('; ');return JSON.stringify(value);}
function safeCell(value){const raw=scalar(value);const dangerous=/^[\s]*[=+@\t\r]/.test(raw)||(/^[\s]*-/.test(raw)&&!/^\s*-?\d+(?:\.\d+)?$/.test(raw));return dangerous?`'${raw}`:raw;}
function quote(value, { quoteAll = false, qualifier = '"', delimiter = ',' } = {}) {
 const s=safeCell(value);const escaped=s.replaceAll(qualifier,qualifier+qualifier);
 return quoteAll||s.includes(delimiter)||s.includes(qualifier)||s.includes('\r')||s.includes('\n')||s.trim()!==s?`${qualifier}${escaped}${qualifier}`:s;
}
function formatCsvValue(value, options) {
 if(value===null||value===undefined)return '';
 if(typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value)){
  const [y,m,d]=value.split('-');const check=new Date(`${value}T00:00:00.000Z`);if(Number.isNaN(check.getTime())||check.toISOString().slice(0,10)!==value)throw new Error('CSV_DATE_INVALID');
  if(options.date_format==='dd/mm/yyyy')return `${d}/${m}/${y}`;
  if(options.date_format==='mm/dd/yyyy')return `${m}/${d}/${y}`;
  if(options.date_format==='yyyyMMdd')return `${y}${m}${d}`;
 }
 let result=scalar(value);
 if(options.decimal_separator===',' && /^-?\d+\.\d+$/.test(result))result=result.replace('.',',');
 return result;
}
export function validateCsvColumns(columns){
 if(!Array.isArray(columns)||columns.length>200)throw new Error('INVALID_CSV_COLUMNS');
 const seen=new Set();for(const c of columns){if(!c||typeof c.header!=='string'||!c.header.trim()||c.header.length>120||typeof c.field_name!=='string'||!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){0,7}$/i.test(c.field_name)||(c.required!==undefined&&typeof c.required!=='boolean'))throw new Error('INVALID_CSV_COLUMN');const key=c.header.trim().toLocaleLowerCase('en');if(seen.has(key))throw new Error('DUPLICATE_CSV_HEADER');seen.add(key);}return true;
}
export function generateShipmentCsv({canonicalData,displayReference,columns,includeBom=false,options={}}){
 if(!canonicalData||typeof canonicalData!=='object'||Array.isArray(canonicalData))throw new Error('CANONICAL_SHIPMENT_DATA_REQUIRED');
 if(!Array.isArray(columns)||columns.length<1)throw new Error('INVALID_CSV_COLUMNS');
 validateCsvColumns(columns);
 const config={delimiter:',',line_ending:'CRLF',encoding:includeBom?'utf-8-bom':'utf-8',include_header:true,quote_all:false,date_format:'iso',decimal_separator:'.',text_qualifier:'"',repeat_field:null,...options};
 if(![',',';','\t','|'].includes(config.delimiter)||!['CRLF','LF'].includes(config.line_ending)||!['utf-8','utf-8-bom'].includes(config.encoding)||typeof config.include_header!=='boolean'||typeof config.quote_all!=='boolean'||!['iso','dd/mm/yyyy','mm/dd/yyyy','yyyyMMdd'].includes(config.date_format)||!['.',','].includes(config.decimal_separator)||config.text_qualifier!=='"'||(config.repeat_field!==null&&(typeof config.repeat_field!=='string'||!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){0,7}$/i.test(config.repeat_field))))throw new Error('INVALID_CSV_OPTIONS');
 const data={...canonicalData,display_reference:displayReference??canonicalData.display_reference};
 let contexts=[data];if(config.repeat_field){const repeated=readPath(data,config.repeat_field);if(!Array.isArray(repeated))throw new Error('CSV_REPEAT_FIELD_NOT_ARRAY');if(!repeated.length)throw new Error('CSV_REPEAT_FIELD_EMPTY');if(repeated.length>5000)throw new Error('CSV_REPEAT_LIMIT_EXCEEDED');contexts=repeated.map((item,index)=>({...data,item,row_index:index+1}));}
 const headers=columns.map(c=>c.header);
 const quoteOptions={quoteAll:config.quote_all,qualifier:config.text_qualifier,delimiter:config.delimiter};
 const rows=[];if(config.include_header)rows.push(headers.map(v=>quote(v,quoteOptions)).join(config.delimiter));
 for(const context of contexts){const values=columns.map(c=>{const value=readPath(context,c.field_name);if(c.required&&(value===undefined||value===null||value===''))throw new Error(`CSV_REQUIRED_FIELD_MISSING:${c.field_name}`);return formatCsvValue(value,config);});rows.push(values.map(v=>quote(v,quoteOptions)).join(config.delimiter));}
 const output=rows.join(config.line_ending==='LF'?'\n':'\r\n')+(config.line_ending==='LF'?'\n':'\r\n');
 return config.encoding==='utf-8-bom'?`\uFEFF${output}`:output;
}
export const DEFAULT_SHIPMENT_CSV_COLUMNS=Object.freeze([
 {header:'Shipment reference',field_name:'display_reference'},
 {header:'Bill of lading number',field_name:'bill_of_lading_number'},
 {header:'Bill of lading type',field_name:'bill_of_lading_type'},
 {header:'Shipper',field_name:'shipper'},
 {header:'Consignee',field_name:'consignee'},
 {header:'Notify party',field_name:'notify_party'},
 {header:'Vessel',field_name:'vessel_name'},
 {header:'Voyage',field_name:'voyage_number'},
 {header:'Port of loading',field_name:'port_of_loading'},
 {header:'Port of discharge',field_name:'port_of_discharge'},
 {header:'Place of delivery',field_name:'place_of_delivery'},
 {header:'Package count',field_name:'package_count'},
 {header:'Package type',field_name:'package_type'},
 {header:'Gross weight',field_name:'gross_weight'},
 {header:'Net weight',field_name:'net_weight'},
 {header:'Measurement',field_name:'measurement'},
 {header:'Goods description',field_name:'goods_description'},
 {header:'Container numbers',field_name:'container_numbers'},
 {header:'Invoice number',field_name:'invoice_number'},
 {header:'Invoice vendor',field_name:'vendor'},
 {header:'Invoice recipient',field_name:'recipient'},
 {header:'Invoice reference',field_name:'invoice_reference'},
 {header:'Invoice currency',field_name:'currency'},
 {header:'Invoice subtotal',field_name:'subtotal'},
 {header:'Invoice VAT amount',field_name:'vat_amount'},
 {header:'Invoice total',field_name:'total'},
 {header:'Packing list number',field_name:'packing_list_number'},
 {header:'Total packages on packing list',field_name:'total_packages'},
 {header:'Packing list net weight',field_name:'total_net_weight'},
 {header:'Packing list gross weight',field_name:'total_gross_weight'},
 {header:'Country of origin',field_name:'country_of_origin'},
 {header:'Country of destination',field_name:'country_of_destination'},
 {header:'Certificate of origin number',field_name:'certificate_number'},
]);
