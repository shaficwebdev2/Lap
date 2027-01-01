const CSV_COLUMNS = ['created_at','actor_email','actor_user_id','actor_kind','action','object_type','object_id','reason','request_id','correlation_id','before_hash','after_hash','metadata'];
function csvCell(value) {
  let text = value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value);
  // Prevent spreadsheet formula execution when administrators open exported CSVs.
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"','""')}"`;
}
export function createAuditCsv(events) {
  const lines = [CSV_COLUMNS.map(csvCell).join(',')];
  for (const event of events) lines.push(CSV_COLUMNS.map(key => csvCell(key === 'actor_email' ? event.actor_email : event[key])).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
function pdfText(value) {
  return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^\x20-\x7E]/g,'?').replaceAll('\\','\\\\').replaceAll('(','\\(').replaceAll(')','\\)');
}
function buildPdfObject(id, body) { return `${id} 0 obj\n${body}\nendobj\n`; }
export function createAuditPdf(events, {tenantName='Company audit history', generatedAt=new Date().toISOString()}={}) {
  const perPage = 18;
  const groups = [];
  for (let i=0;i<events.length;i+=perPage) groups.push(events.slice(i,i+perPage));
  if (!groups.length) groups.push([]);
  const objects = new Map();
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objects.set(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds=[];
  groups.forEach((rows,index)=>{
    const pageId=4+index*2, contentId=pageId+1;pageIds.push(pageId);
    const commands=['BT','/F1 14 Tf','50 750 Td',`(${pdfText(tenantName)} - Audit History) Tj`,'/F1 8 Tf','0 -16 Td',`(Generated: ${pdfText(generatedAt)} | Records: ${events.length}) Tj`,'0 -18 Td'];
    for(const event of rows){
      const actor=event.actor_email??event.actor_user_id??event.actor_kind??'Unknown actor';
      const line=`${event.created_at??''} | ${event.action??''} | ${actor} | ${event.object_type??''}:${event.object_id??''}`;
      commands.push(`(${pdfText(line).slice(0,180)}) Tj`,'0 -14 Td');
      if(event.reason){commands.push(`(Reason: ${pdfText(event.reason).slice(0,150)}) Tj`,'0 -12 Td');}
    }
    commands.push('ET');
    const stream=commands.join('\n');
    objects.set(pageId,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
    objects.set(contentId,`<< /Length ${Buffer.byteLength(stream,'ascii')} >>\nstream\n${stream}\nendstream`);
  });
  objects.set(2,`<< /Type /Pages /Kids [${pageIds.map(id=>`${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
  const maxId=Math.max(...objects.keys());let pdf='%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';const offsets=new Array(maxId+1).fill(0);
  for(let id=1;id<=maxId;id++){if(!objects.has(id))continue;offsets[id]=Buffer.byteLength(pdf,'binary');pdf+=buildPdfObject(id,objects.get(id));}
  const xref=Buffer.byteLength(pdf,'binary');pdf+=`xref\n0 ${maxId+1}\n0000000000 65535 f \n`;
  for(let id=1;id<=maxId;id++)pdf+=objects.has(id)?`${String(offsets[id]).padStart(10,'0')} 00000 n \n`:'0000000000 00000 f \n';
  pdf+=`trailer\n<< /Size ${maxId+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf,'binary');
}
