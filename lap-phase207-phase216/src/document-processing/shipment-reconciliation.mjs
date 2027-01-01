const IDENTIFIERS = [
  { key: 'bill_of_lading_number', fields: ['bill_of_lading_number', 'bl_number', 'bol_number', 'manifest_bill_entries'], nested: 'bill_of_lading_number', strength: 'strong' },
  { key: 'master_bill_number', fields: ['master_bill_number', 'mbl_number', 'master_bol_number', 'parent_master_bill_number', 'manifest_bill_entries'], nested: 'master_bill_number', strength: 'strong' },
  { key: 'house_bill_number', fields: ['house_bill_number', 'hbl_number', 'house_bol_number', 'manifest_bill_entries'], nested: 'house_bill_number', strength: 'strong' },
  { key: 'container_number', fields: ['container_numbers', 'container_number', 'containers', 'manifest_bill_entries'], nested: 'container_numbers', strength: 'strong' },
  { key: 'invoice_reference', fields: ['invoice_number', 'invoice_reference', 'reference_invoice', 'invoice_ref'], strength: 'strong' },
  { key: 'delivery_order_number', fields: ['delivery_order_number', 'delivery_order_no'], strength: 'strong' },
];

const COMPARISONS = [
  { key: 'bill_of_lading_number', fields: ['bill_of_lading_number', 'bl_number', 'bol_number', 'manifest_bill_entries'], nested: 'bill_of_lading_number', severity: 'critical' },
  { key: 'master_bill_number', fields: ['master_bill_number', 'mbl_number', 'master_bol_number', 'manifest_bill_entries'], nested: 'master_bill_number', severity: 'critical' },
  { key: 'house_bill_number', fields: ['house_bill_number', 'hbl_number', 'house_bol_number', 'manifest_bill_entries'], nested: 'house_bill_number', severity: 'critical' },
  { key: 'container_numbers', fields: ['container_numbers', 'container_number', 'containers', 'manifest_bill_entries'], nested: 'container_numbers', severity: 'critical', set: true },
  { key: 'package_count', fields: ['package_count', 'number_of_packages', 'total_packages', 'manifest_bill_entries'], nested: 'package_count', severity: 'high', numeric: true },
  { key: 'package_type', fields: ['package_type', 'package_kind', 'manifest_bill_entries'], nested: 'package_kind', severity: 'normal' },
  { key: 'gross_weight', fields: ['gross_weight', 'total_gross_weight', 'gross_weight_kg', 'manifest_bill_entries'], nested: 'gross_weight_kg', severity: 'critical', numericUnit: true },
  { key: 'consignee', fields: ['consignee'], severity: 'high' },
  { key: 'shipper', fields: ['shipper', 'exporter'], severity: 'high' },
  { key: 'vessel', fields: ['vessel_name', 'vessel', 'manifest_vessel_name'], severity: 'high' },
  { key: 'voyage', fields: ['voyage_number', 'voyage', 'manifest_voyage_number'], severity: 'high' },
  { key: 'port_of_loading', fields: ['port_of_loading', 'loading_port', 'manifest_port_of_loading'], severity: 'high' },
  { key: 'port_of_discharge', fields: ['port_of_discharge', 'discharge_port', 'manifest_port_of_discharge'], severity: 'high' },
  { key: 'place_of_delivery', fields: ['place_of_delivery', 'final_destination', 'manifest_final_destination'], severity: 'high' },
  { key: 'country_of_origin', fields: ['country_of_origin'], severity: 'high' },
];

function normalizeText(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('en').replace(/&/g, ' and ').replace(/[^a-z0-9]/g, '');
}
function normalizeIdentifier(value) {
  return normalizeText(value).toUpperCase();
}
function asValues(value) {
  if (Array.isArray(value)) return value.flatMap(asValues);
  if (value && typeof value === 'object') {
    if (typeof value.container_number === 'string') return [value.container_number];
    if (typeof value.value === 'string' || typeof value.value === 'number') return [value.value];
    return [];
  }
  return value === null || value === undefined || value === '' ? [] : [value];
}
function readField(document, aliases, nestedKey = null) {
  const fields = Array.isArray(document.fields) ? document.fields : [];
  const found = [];
  for (const field of fields) {
    if (!aliases.includes(field.field_name) || (field.field_state && field.field_state !== 'present') || (field.candidate_index != null && field.candidate_index !== 1) || field.value_json == null) continue;
    const evidence = evidenceFor(document, field.field_name);
    if (field.field_name === 'manifest_bill_entries' && Array.isArray(field.value_json)) {
      for (const entry of field.value_json) {
        if (!entry || typeof entry !== 'object') continue;
        const nested = nestedKey === 'container_numbers' ? (Array.isArray(entry.container_numbers) ? entry.container_numbers : []) : (nestedKey && entry[nestedKey] != null ? [entry[nestedKey]] : []);
        for (const value of nested) {
          const normalized = normalizeIdentifier(value);
          if (normalized) found.push({ value: String(value), normalized, fieldName: field.field_name, evidence: [{ pageNumber: entry.page_number ?? null, sourceText: String(entry.source_text ?? '').slice(0,1000), evidenceKind: 'digital_pdf_text' }] });
        }
      }
      continue;
    }
    for (const value of asValues(field.value_json)) {
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      const normalized = normalizeIdentifier(value);
      if (normalized) found.push({ value: String(value), normalized, fieldName: field.field_name, evidence });
    }
  }
  return found;
}
function evidenceFor(document, fieldName) {
  return (document.evidence ?? []).filter(item => item.field_name === fieldName).map(item => ({
    pageNumber: item.page_number ?? null,
    sourceText: String(item.source_text ?? '').slice(0, 1000),
    evidenceKind: item.evidence_kind ?? null,
  }));
}
function pairKey(a, b) { return [a, b].sort().join('::'); }
function unionFind(ids) {
  const parent = new Map(ids.map(id => [id, id]));
  const find = x => { let p = parent.get(x); while (p !== parent.get(p)) p = parent.get(p); let n=x; while(parent.get(n)!==p){const next=parent.get(n);parent.set(n,p);n=next;} return p; };
  const union = (a,b) => { const ra=find(a), rb=find(b); if(ra!==rb) parent.set(rb,ra); };
  return { find, union };
}
function normalizeComparable(value, mode, fieldName = null) {
  if (mode === 'numeric') {
    const raw = String(value).trim().replace(/,/g, '');
    const match = raw.match(/^(-?\d+(?:\.\d+)?)(?:\s+[a-z][a-z -]*)?$/i);
    if (!match) return null;
    return Number(match[1]).toString();
  }
  if (mode === 'numericUnit') {
    const match = String(value).trim().replace(/,/g, '').match(/^(-?\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|g|grams?|mt|tonnes?|tons?)?$/i);
    if (!match) return null;
    const unit = (match[2] ?? (fieldName === 'gross_weight_kg' ? 'kg' : '')).toLowerCase();
    if (!unit) return null; // Unitless weight values are not compared.
    const factor = /^(?:g|gram|grams)$/.test(unit) ? 0.001 : /^(?:mt|tonne|tonnes|ton|tons)$/.test(unit) ? 1000 : 1;
    return `${Number((Number(match[1]) * factor).toFixed(6))}kg`;
  }
  return normalizeText(value);
}

/**
 * Deterministic, evidence-preserving reconciliation. Only exact strong identifiers
 * create shipment groups. Party names, vessel names and dates never auto-link records.
 */
export function reconcileShipmentDocuments(documents) {
  if (!Array.isArray(documents)) throw new Error('RECONCILIATION_DOCUMENTS_REQUIRED');
  if (documents.length > 500) throw new Error('RECONCILIATION_DOCUMENT_LIMIT_EXCEEDED');
  const ids = new Set();
  for (const doc of documents) {
    if (!doc || typeof doc.documentId !== 'string' || !doc.documentId.trim()) throw new Error('RECONCILIATION_DOCUMENT_ID_REQUIRED');
    if (typeof doc.tenantId !== 'string' || !doc.tenantId.trim()) throw new Error('RECONCILIATION_TENANT_ID_REQUIRED');
    if (ids.has(doc.documentId)) throw new Error('RECONCILIATION_DUPLICATE_DOCUMENT_ID');
    ids.add(doc.documentId);
    if (!Array.isArray(doc.fields)) throw new Error('RECONCILIATION_FIELDS_REQUIRED');
  }
  const ordered = [...documents].sort((a,b) => a.documentId.localeCompare(b.documentId));
  const edges = new Map();
  const index = new Map();
  for (const doc of ordered) {
    for (const definition of IDENTIFIERS) {
      for (const item of readField(doc, definition.fields, definition.nested)) {
        const key = `${definition.key}:${item.normalized}`;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push({ doc, definition, item });
      }
    }
  }
  for (const [identifier, entries] of index) {
    const uniqueDocs = [...new Map(entries.map(entry => [entry.doc.documentId, entry])).values()];
    for (let i=0;i<uniqueDocs.length;i++) for (let j=i+1;j<uniqueDocs.length;j++) {
      const a=uniqueDocs[i], b=uniqueDocs[j];
      if (a.doc.tenantId && b.doc.tenantId && a.doc.tenantId !== b.doc.tenantId) continue;
      const key=pairKey(a.doc.documentId,b.doc.documentId);
      if(!edges.has(key)) edges.set(key,{documentIds:[a.doc.documentId,b.doc.documentId].sort(),matchStatus:'matched_by_strong_identifier',matchedIdentifiers:[]});
      const edge=edges.get(key);
      const identifierType=identifier.slice(0,identifier.indexOf(':'));
      if(!edge.matchedIdentifiers.some(x=>x.type===identifierType&&x.normalized===identifier.slice(identifier.indexOf(':')+1))) {
        edge.matchedIdentifiers.push({type:identifierType,normalized:identifier.slice(identifier.indexOf(':')+1),sourceDocuments:[a.doc.documentId,b.doc.documentId].sort(),evidence:[...a.item.evidence,...b.item.evidence]});
      }
    }
  }
  const edgeList=[...edges.values()].sort((a,b)=>a.documentIds.join('|').localeCompare(b.documentIds.join('|')));
  // A manifest may contain multiple B/L rows and therefore legitimately belong to
  // several shipments. It must never act as a union-find bridge between those shipments.
  const manifestIds=new Set(ordered.filter(d=>d.documentType==='cargo_manifest').map(d=>d.documentId));
  const parentMasterIds=new Set(ordered.filter(d=>{
    if(d.documentType==='master_bill_of_lading'||d.documentType==='master_bill')return true;
    const types=readField(d,['bill_of_lading_type']).map(x=>String(x.value).toLowerCase());
    const house=readField(d,['house_bill_number','hbl_number','house_bol_number']).length>0;
    return types.includes('master')&&!house;
  }).map(d=>d.documentId));
  const multiParentIds=new Set([...manifestIds,...parentMasterIds]);
  const shipmentDocumentIds=ordered.filter(d=>!multiParentIds.has(d.documentId)).map(d=>d.documentId);
  const uf=unionFind(shipmentDocumentIds);
  // A shared MBL is a parent-child relationship, not proof that two distinct HBLs
  // are the same shipment. Parent MBL documents and multi-shipment manifests never bridge groups.
  for(const edge of edgeList) if(!multiParentIds.has(edge.documentIds[0])&&!multiParentIds.has(edge.documentIds[1])&&edge.matchedIdentifiers.some(x=>x.type!=='master_bill_number')) uf.union(...edge.documentIds);
  const groups=new Map();
  for(const doc of ordered.filter(d=>!multiParentIds.has(d.documentId))){const root=uf.find(doc.documentId);if(!groups.has(root))groups.set(root,[]);groups.get(root).push(doc.documentId);}
  const baseGroups=[...groups.values()];
  const parentMatches=new Map();
  for(const parentId of multiParentIds){const matches=new Set(edgeList.filter(e=>e.documentIds.includes(parentId)).flatMap(e=>e.documentIds.filter(id=>id!==parentId)));parentMatches.set(parentId,matches);}
  const shipments=baseGroups.map(base=>{const members=new Set(base);for(const [parentId,matched] of parentMatches)if(base.some(id=>matched.has(id)))members.add(parentId);return {documentIds:[...members].sort(),groupingBasis:'exact_shared_strong_identifier',requiresHumanConfirmation:true,manifestDocuments:[...members].filter(id=>manifestIds.has(id)),masterBillDocuments:[...members].filter(id=>parentMasterIds.has(id))};}).filter(group=>group.documentIds.length>1).sort((a,b)=>a.documentIds[0].localeCompare(b.documentIds[0]));

  const conflicts=[];
  for (const shipment of shipments) {
    const memberDocs = ordered.filter(doc => shipment.documentIds.includes(doc.documentId) && doc.documentType!=='cargo_manifest' && !parentMasterIds.has(doc.documentId));
    for(const rule of COMPARISONS){
      const values=[];
      for(const doc of memberDocs){
        const found=readField(doc,rule.fields,rule.nested);
        if(!found.length) continue;
        const mode=rule.numeric?'numeric':rule.numericUnit?'numericUnit':null;
        const normalizedValues=[...new Set(found.map(x=>normalizeComparable(x.value,mode,x.fieldName)).filter(Boolean))];
        for(const normalized of normalizedValues) values.push({documentId:doc.documentId,documentType:doc.documentType??'unknown',normalized,rawValues:[...new Set(found.filter(x=>normalizeComparable(x.value,mode,x.fieldName)===normalized).map(x=>x.value))],evidence:found.filter(x=>normalizeComparable(x.value,mode,x.fieldName)===normalized).flatMap(x=>x.evidence)});
      }
      const distinct=[...new Set(values.map(x=>x.normalized))];
      if(distinct.length>1 && values.length>1){
        conflicts.push({shipmentDocumentIds:shipment.documentIds,field:rule.key,severity:rule.severity,status:'unresolved_cross_document_difference',values,documentIds:[...new Set(values.map(x=>x.documentId))].sort(),requiresHumanResolution:true,reasonCode:'CROSS_DOCUMENT_VALUES_DIFFER'});
      }
    }
  }


  // Weak contextual similarities are surfaced separately; they never create groups.
  const suggestions=[];
  for(let i=0;i<ordered.length;i++) for(let j=i+1;j<ordered.length;j++){
    const a=ordered[i],b=ordered[j];
    if(a.tenantId&&b.tenantId&&a.tenantId!==b.tenantId) continue;
    if(edges.has(pairKey(a.documentId,b.documentId))) continue;
    const shared=[];
    for(const [label,aliases] of [['consignee',['consignee','recipient','buyer']],['shipper',['shipper','exporter','vendor','seller']],['vessel',['vessel_name','vessel']]]){
      const av=readField(a,aliases).map(x=>x.normalized),bv=readField(b,aliases).map(x=>x.normalized);
      if(av.some(x=>bv.includes(x))) shared.push(label);
    }
    if(shared.length>=2) suggestions.push({documentIds:[a.documentId,b.documentId],status:'weak_context_only_review_suggested',sharedContext:shared,createsShipmentLink:false});
  }
  return {
    schemaVersion:'shipment-reconciliation-v1.0.0',
    shipments,
    matches:edgeList,
    conflicts,
    reviewSuggestions:suggestions,
    diagnostics:{inputDocumentCount:ordered.length,matchedPairCount:edgeList.length,shipmentGroupCount:shipments.length,conflictCount:conflicts.length,weakSuggestionCount:suggestions.length,autoApproval:false,confidenceCalibrated:false},
  };
}
