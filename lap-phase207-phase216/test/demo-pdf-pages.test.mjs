import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,chmod,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {renderDemoPdfPage} from '../src/services/demo-pdf-pages.mjs';

test('PDF page renderer uses bounded pdfinfo/pdftoppm commands and returns the requested page',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lap-test-pdf-'));
 try{
  const info=join(dir,'pdfinfo');const render=join(dir,'pdftoppm');
  await writeFile(info,'#!/bin/sh\nprintf "Pages: 3\\n"\n');
  await writeFile(render,'#!/bin/sh\nfor last do :; done\nprintf "png" > "${last}.png"\n');
  await chmod(info,0o700);await chmod(render,0o700);
  const result=await renderDemoPdfPage(Buffer.from('%PDF-test'),2,{pdfinfo:info,pdftoppm:render});
  assert.equal(result.pageNumber,2);assert.equal(result.pageCount,3);assert.equal(result.png.toString(),'png');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('PDF page renderer rejects invalid files, page numbers and excessive page counts',async()=>{
 await assert.rejects(()=>renderDemoPdfPage(Buffer.from('not a pdf'),1),e=>e.code==='DEMO_PDF_INVALID');
 await assert.rejects(()=>renderDemoPdfPage(Buffer.from('%PDF-test'),0),e=>e.code==='DEMO_PDF_PAGE_INVALID');
 const dir=await mkdtemp(join(tmpdir(),'lap-test-pdf-limit-'));
 try{
  const info=join(dir,'pdfinfo');await writeFile(info,'#!/bin/sh\nprintf "Pages: 101\\n"\n');await chmod(info,0o700);
  await assert.rejects(()=>renderDemoPdfPage(Buffer.from('%PDF-test'),1,{pdfinfo:info}),e=>e.code==='DEMO_PDF_PAGE_LIMIT_EXCEEDED');
 }finally{await rm(dir,{recursive:true,force:true});}
});
