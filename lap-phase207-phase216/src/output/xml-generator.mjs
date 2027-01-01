const NAME=/^(?:[A-Za-z_][A-Za-z0-9_.-]*:)?[A-Za-z_][A-Za-z0-9_.-]*$/;
const RESERVED_PATH_SEGMENTS=new Set(['__proto__','prototype','constructor']);
const TRANSFORMS=new Set(['trim','uppercase','lowercase','collapse_whitespace','date_dd_mm_yyyy','date_mm_dd_yyyy','date_yyyymmdd','decimal_comma','decimal_dot']);
const XML_NAMESPACE='http://www.w3.org/XML/1998/namespace';

function xmlEscape(value){
 const input=String(value);
 for(const character of input){
  const point=character.codePointAt(0);
  if(!(point===0x9||point===0xA||point===0xD||(point>=0x20&&point<=0xD7FF)||(point>=0xE000&&point<=0xFFFD)||(point>=0x10000&&point<=0x10FFFF)))throw new Error('XML_INVALID_CONTROL_CHARACTER');
 }
 return input.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
}

function parsePath(path){
 if(typeof path!=='string'||!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){0,7}$/i.test(path))throw new Error('INVALID_XML_FIELD_PATH');
 const segments=path.split('.');
 if(segments.some(segment=>RESERVED_PATH_SEGMENTS.has(segment)))throw new Error('INVALID_XML_FIELD_PATH');
 return segments;
}
function pathValue(root,path){
 return parsePath(path).reduce((value,key)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.hasOwn(value,key)?value[key]:undefined,root);
}
function scalar(value){return value===null||['string','number','boolean'].includes(typeof value);}
function validateLookup(value){
 if(value===undefined)return;
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>1000||Object.entries(value).some(([key,item])=>key.length>200||!(item===null||['string','number','boolean'].includes(typeof item))))throw new Error('INVALID_XML_CODE_LOOKUP');
}
function applyLookup(value,lookup){
 if(value===undefined||value===null||lookup===undefined)return value;
 const key=String(value);if(!Object.hasOwn(lookup,key))throw new Error(`XML_CODE_LOOKUP_MISSING:${key.slice(0,80)}`);return lookup[key];
}
function validateTransforms(value){
 if(value===undefined)return;
 const list=Array.isArray(value)?value:[value];
 if(list.length>4||list.some(item=>typeof item!=='string'||!TRANSFORMS.has(item)))throw new Error('INVALID_XML_TRANSFORM');
}
function applyTransforms(value,transforms){
 if(value===undefined||value===null)return value;
 const list=transforms===undefined?[]:(Array.isArray(transforms)?transforms:[transforms]);
 let result=String(value);
 for(const transform of list){
  if(transform==='trim')result=result.trim();
  else if(transform==='uppercase')result=result.toUpperCase();
  else if(transform==='lowercase')result=result.toLowerCase();
  else if(transform==='collapse_whitespace')result=result.replace(/\s+/g,' ').trim();
  else if(transform.startsWith('date_')){const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(result);if(!match)throw new Error('XML_DATE_TRANSFORM_REQUIRES_ISO_DATE');const check=new Date(`${result}T00:00:00.000Z`);if(Number.isNaN(check.getTime())||check.toISOString().slice(0,10)!==result)throw new Error('XML_DATE_INVALID');const [,y,m,d]=match;result=transform==='date_dd_mm_yyyy'?`${d}/${m}/${y}`:transform==='date_mm_dd_yyyy'?`${m}/${d}/${y}`:`${y}${m}${d}`;}
  else if(transform==='decimal_comma'||transform==='decimal_dot'){if(!/^-?\d+(?:[.,]\d+)?$/.test(result))throw new Error('XML_DECIMAL_TRANSFORM_REQUIRES_NUMBER');result=result.replace(/[.,]/,transform==='decimal_comma'?',':'.');}
  else throw new Error('INVALID_XML_TRANSFORM');
 }
 return result;
}
function validateCondition(condition){
 if(condition===undefined)return;
 if(!condition||typeof condition!=='object'||Array.isArray(condition))throw new Error('INVALID_XML_CONDITION');
 const keys=Object.keys(condition);
 if(keys.some(key=>!['field','equals','not_equals','one_of','exists'].includes(key))||!Object.hasOwn(condition,'field'))throw new Error('INVALID_XML_CONDITION');
 parsePath(condition.field);
 const operators=['equals','not_equals','one_of','exists'].filter(key=>Object.hasOwn(condition,key));
 if(operators.length!==1)throw new Error('INVALID_XML_CONDITION');
 const operator=operators[0],value=condition[operator];
 if(operator==='one_of'){
  if(!Array.isArray(value)||value.length<1||value.length>100||value.some(item=>!scalar(item)))throw new Error('INVALID_XML_CONDITION');
 }else if(operator==='exists'){
  if(typeof value!=='boolean')throw new Error('INVALID_XML_CONDITION');
 }else if(!scalar(value))throw new Error('INVALID_XML_CONDITION');
}
function conditionMatches(condition,context){
 if(!condition)return true;
 const value=pathValue(context,condition.field);
 if(Object.hasOwn(condition,'exists'))return (value!==undefined&&value!==null&&value!=='')===condition.exists;
 if(Object.hasOwn(condition,'equals'))return value===condition.equals;
 if(Object.hasOwn(condition,'not_equals'))return value!==condition.not_equals;
 return condition.one_of.some(candidate=>candidate===value);
}
function validateAttributeDefinition(definition){
 if(scalar(definition))return;
 if(!definition||typeof definition!=='object'||Array.isArray(definition)||typeof definition.field!=='string')throw new Error('INVALID_XML_ATTRIBUTE_MAPPING');
 parsePath(definition.field);
 if(definition.required!==undefined&&typeof definition.required!=='boolean')throw new Error('INVALID_XML_REQUIRED_FLAG');
 if(definition.default!==undefined&&!scalar(definition.default))throw new Error('INVALID_XML_DEFAULT');
 validateLookup(definition.lookup);
 validateTransforms(definition.transform);
}
export function validateXmlMapping(mapping){
 if(!mapping||typeof mapping!=='object'||Array.isArray(mapping)||!mapping.root)throw new Error('XML_MAPPING_REQUIRED');
 if(!NAME.test(mapping.root.name??''))throw new Error('INVALID_XML_MAPPING_NODE');
 if(!Array.isArray(mapping.root.children)||mapping.root.children.length>500)throw new Error('XML_ROOT_CHILDREN_REQUIRED');
 if(['field','text','default','repeat','repeat_value','when','transform'].some(key=>Object.hasOwn(mapping.root,key)))throw new Error('INVALID_XML_ROOT_MAPPING');
 function visit(node,depth=0){
  if(depth>16)throw new Error('XML_MAPPING_DEPTH_EXCEEDED');
  if(!node||typeof node!=='object'||Array.isArray(node)||!NAME.test(node.name??''))throw new Error('INVALID_XML_MAPPING_NODE');
  if(node.required!==undefined&&typeof node.required!=='boolean')throw new Error('INVALID_XML_REQUIRED_FLAG');
  if(node.repeat!==undefined&&node.repeat!==null)parsePath(node.repeat);
  if(node.repeat_value!==undefined&&typeof node.repeat_value!=='boolean')throw new Error('INVALID_XML_REPEAT_VALUE_FLAG');
  if(node.repeat_value===true&&(!node.repeat||node.field!==undefined))throw new Error('INVALID_XML_REPEAT_VALUE_MAPPING');
  if(node.field!==undefined)parsePath(node.field);
  if(node.default!==undefined&&(node.default===null||!scalar(node.default)))throw new Error('INVALID_XML_DEFAULT');
  validateLookup(node.lookup);
  validateTransforms(node.transform);
  validateCondition(node.when);
  const hasChildren=node.children!==undefined;
  const hasField=Object.hasOwn(node,'field'),hasText=Object.hasOwn(node,'text'),hasDefault=Object.hasOwn(node,'default');
  if((hasField&&hasText)||(hasText&&hasDefault)||(hasChildren&&(hasField||hasText||hasDefault||node.repeat_value===true))||(node.repeat_value===true&&(hasField||hasText||hasDefault)))throw new Error('XML_MAPPING_NODE_HAS_MULTIPLE_VALUE_SOURCES');
  if(hasChildren){if(!Array.isArray(node.children)||node.children.length>500)throw new Error('INVALID_XML_MAPPING_CHILDREN');node.children.forEach(child=>visit(child,depth+1));}
  else if(!hasField&&!hasText&&!hasDefault&&node.repeat_value!==true)throw new Error('XML_MAPPING_NODE_NEEDS_FIELD_OR_CHILDREN');
  if(node.text!==undefined&&(typeof node.text!=='string'&&typeof node.text!=='number'))throw new Error('INVALID_XML_LITERAL');
  if(node.attributes!==undefined){if(!node.attributes||typeof node.attributes!=='object'||Array.isArray(node.attributes)||Object.keys(node.attributes).length>50)throw new Error('INVALID_XML_ATTRIBUTES');for(const [name,definition] of Object.entries(node.attributes)){if(!NAME.test(name))throw new Error('INVALID_XML_ATTRIBUTE_NAME');validateAttributeDefinition(definition);}}
 }
 mapping.root.children.forEach(child=>visit(child,1));
 if(mapping.root.attributes!==undefined)visit({name:mapping.root.name,children:[],attributes:mapping.root.attributes});
 return true;
}
function applyDefault(value,definition){return value===undefined||value===null||value===''?definition.default:value;}
function resolveAttribute(definition,context){
 if(scalar(definition))return definition;
 let value=applyDefault(pathValue(context,definition.field),definition);value=applyLookup(value,definition.lookup);
 if(value===undefined||value===null||value===''){if(definition.required)throw new Error(`XML_REQUIRED_ATTRIBUTE_MISSING:${definition.field}`);return undefined;}
 if(!scalar(value))throw new Error(`XML_ATTRIBUTE_MUST_BE_SCALAR:${definition.field}`);
 return applyTransforms(value,definition.transform);
}
function addNamespace(name,value,bindings){
 if(name==='xmlns'){
  bindings['']=String(value);return;
 }
 if(name.startsWith('xmlns:')){
  const prefix=name.slice(6),uri=String(value);
  if(prefix==='xmlns'||(prefix==='xml'&&uri!==XML_NAMESPACE)||(prefix!=='xml'&&uri===XML_NAMESPACE)||!uri)throw new Error('XML_INVALID_NAMESPACE_DECLARATION');
  bindings[prefix]=uri;
 }
}
function assertQNameBound(name,bindings,isAttribute=false){
 const separator=name.indexOf(':');
 if(separator<0)return;
 const prefix=name.slice(0,separator);
 if(prefix==='xml')return;
 if(!Object.hasOwn(bindings,prefix)||!bindings[prefix])throw new Error(`XML_UNBOUND_NAMESPACE_PREFIX:${prefix}`);
}
function renderAttributes(node,context,parentBindings){
 let output='';const bindings={...parentBindings};const entries=Object.entries(node.attributes??{});const resolved=[];
 for(const [name,definition] of entries){
  const value=resolveAttribute(definition,context);
  if(value===undefined||value===null||value==='')continue;
  addNamespace(name,value,bindings);resolved.push([name,value]);
 }
 for(const [name,value] of resolved){if(name!=='xmlns'&&!name.startsWith('xmlns:'))assertQNameBound(name,bindings,true);output+=` ${name}="${xmlEscape(value)}"`;}
 return {output,bindings};
}
function renderNode(node,context,depth=0,parentBindings={'xml':XML_NAMESPACE}){
 if(depth>16)throw new Error('XML_MAPPING_DEPTH_EXCEEDED');
 if(node.repeat){
  const list=pathValue(context,node.repeat);
  if(list===undefined||list===null){if(node.required)throw new Error(`XML_REQUIRED_FIELD_MISSING:${node.repeat}`);return '';}
  if(!Array.isArray(list))throw new Error(`XML_REPEAT_FIELD_NOT_ARRAY:${node.repeat}`);
  if(list.length>5000)throw new Error('XML_REPEAT_LIMIT_EXCEEDED');
  if(node.required&&list.length===0)throw new Error(`XML_REQUIRED_FIELD_MISSING:${node.repeat}`);
  return list.map(item=>renderNode({...node,repeat:null},node.repeat_value?{__repeat_value:item}:item,depth+1,parentBindings)).join('');
 }
 if(!conditionMatches(node.when,context))return '';
 const {output:attributes,bindings}=renderAttributes(node,context,parentBindings);
 assertQNameBound(node.name,bindings);
 let content='';
 if(node.children){content=node.children.map(child=>renderNode(child,context,depth+1,bindings)).join('');}
 else if(node.repeat_value){let value=context?.__repeat_value;value=applyLookup(value,node.lookup);if(value===undefined||value===null||value===''){if(node.required)throw new Error('XML_REQUIRED_REPEAT_VALUE_MISSING');return '';}if(!scalar(value))throw new Error('XML_REPEAT_VALUE_MUST_BE_SCALAR');content=xmlEscape(applyTransforms(value,node.transform));}
 else if(node.field){let value=applyDefault(pathValue(context,node.field),node);value=applyLookup(value,node.lookup);if(value===undefined||value===null||value===''){if(node.required)throw new Error(`XML_REQUIRED_FIELD_MISSING:${node.field}`);return '';}if(!scalar(value))throw new Error(`XML_FIELD_MUST_BE_SCALAR:${node.field}`);content=xmlEscape(applyTransforms(value,node.transform));}
 else if(node.default!==undefined){content=xmlEscape(applyTransforms(node.default,node.transform));}
 else if(node.text!==undefined){content=xmlEscape(node.text);}
 else throw new Error('XML_MAPPING_NODE_NEEDS_FIELD_OR_CHILDREN');
 return `<${node.name}${attributes}>${content}</${node.name}>`;
}
export function generateMappedXml({data,mapping}){
 if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('XML_DATA_REQUIRED');
 validateXmlMapping(mapping);
 const root={...mapping.root,required:true};
 const {output:attributes,bindings}=renderAttributes(root,data,{'xml':XML_NAMESPACE});
 assertQNameBound(root.name,bindings);
 const content=root.children.map(child=>renderNode(child,data,1,bindings)).join('');
 return `<?xml version="1.0" encoding="UTF-8"?>\n<${root.name}${attributes}>${content}</${root.name}>\n`;
}
