const FIELD_ALIASES = Object.freeze({
  bill_of_lading_number: ['bill of lading number','bill of lading no','bill of lading','bl number','bl no','b l number','b l no','bol number','bol no','waybill number'],
  bill_of_lading_type: ['bill of lading type','bl type','bol type'],
  shipper: ['shipper','exporter','consignor'],
  consignee: ['consignee','importer'],
  notify_party: ['notify party','notify'],
  vessel_name: ['vessel','vessel name','ship name'],
  voyage_number: ['voyage','voyage number','voyage no'],
  port_of_loading: ['port of loading','loading port'],
  port_of_discharge: ['port of discharge','discharge port'],
  place_of_delivery: ['place of delivery','final destination'],
  container_numbers: ['container number','container numbers','container no','container nos','container list'],
  package_count: ['package count','number of packages','no of packages','packages count','pieces'],
  package_type: ['package type','kind of packages'],
  goods_description: ['goods description','description of goods','commodity'],
  gross_weight: ['gross weight','total gross weight'],
  net_weight: ['net weight','total net weight'],
  measurement: ['measurement','volume','total measurement'],
  invoice_number: ['invoice number','invoice no'],
  invoice_reference: ['invoice reference','invoice ref'],
  currency: ['currency','invoice currency'],
  total: ['invoice total','total amount','grand total'],
  country_of_origin: ['country of origin','origin country'],
  country_of_destination: ['country of destination','destination country'],
  certificate_number: ['certificate number','certificate of origin number','coo number'],
});
function normalize(value){return String(value??'').normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2').toLocaleLowerCase('en').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');}
const ALIAS_INDEX = new Map();
for(const [field,aliases] of Object.entries(FIELD_ALIASES)) for(const alias of [field.replaceAll('_',' '),...aliases]) {const key=normalize(alias);const values=ALIAS_INDEX.get(key)??new Set();values.add(field);ALIAS_INDEX.set(key,values);}
function propose(sourceName,sourceKind,aliasName=sourceName){const key=normalize(aliasName);const fields=[...(ALIAS_INDEX.get(key)??[])];if(fields.length!==1)return {source_name:sourceName,...(sourceName!==aliasName?{source_path:sourceName}:{}),source_kind:sourceKind,target_field:null,match_type:'unmatched',review_status:'unmapped',risk:'unknown',reason:fields.length?'Alias matches more than one canonical field.':'No exact approved alias exists.'};const target=fields[0];const risk=['bill_of_lading_number','shipper','consignee','container_numbers','gross_weight','invoice_number','total'].includes(target)?'critical':['package_count','goods_description','net_weight','currency','country_of_origin','country_of_destination'].includes(target)?'high':'normal';return {source_name:sourceName,...(sourceName!==aliasName?{source_path:sourceName}:{}),source_kind:sourceKind,target_field:target,match_type:'exact_normalized_alias',review_status:'human_approval_required',risk,reason:'Exact normalized label alias; sample values were not used to infer this mapping.'};}
export function buildFormatMappingProposals(analysis){if(!analysis||analysis.status!=='analysis_ready')return {status:'not_available',proposals:[],unmapped:[]};let sources=[];if(analysis.kind==='csv')sources=(analysis.columns??[]).map(x=>({name:x.name,kind:'csv_column'}));else if(analysis.kind==='xml')sources=(analysis.element_paths?.length?analysis.element_paths:(analysis.elements??[])).map(x=>{const name=x.path??x.name;return {name,alias:name.split('/').at(-1).split(':').at(-1),kind:'xml_element'};});else if(analysis.kind==='xlsx')sources=(analysis.columns??[]).map(x=>({name:x.name,kind:'xlsx_column'}));else return {status:'not_available',proposals:[],unmapped:[]};const proposals=sources.map(x=>propose(x.name,x.kind,x.alias??x.name));const byTarget=new Map();for(const p of proposals)if(p.target_field){const list=byTarget.get(p.target_field)??[];list.push(p);byTarget.set(p.target_field,list);}for(const list of byTarget.values())if(list.length>1)for(const p of list){p.review_status='conflict_requires_resolution';p.reason='Multiple source labels propose the same canonical field; resolve manually before approval.';}return {status:'draft_only',mapping_version:'1.1.0',policy:'No mapping is applied automatically. Human review and explicit approval are mandatory.',proposals,unmapped:proposals.filter(x=>!x.target_field).map(x=>x.source_name),conflicts:[...byTarget.entries()].filter(([,v])=>v.length>1).map(([target_field,v])=>({target_field,source_names:v.map(x=>x.source_name)}))};}
