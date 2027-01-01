import { mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const runFile = promisify(execFile);
const MAX_PAGES = 100;
const MAX_PAGE_IMAGE_BYTES = 8 * 1024 * 1024;

function fail(code) { const error = new Error(code); error.code = code; throw error; }

export async function renderDemoPdfPage(bytes, pageNumber, { pdfinfo = 'pdfinfo', pdftoppm = 'pdftoppm' } = {}) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 8 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') fail('DEMO_PDF_INVALID');
  if (!Number.isInteger(pageNumber) || pageNumber < 1) fail('DEMO_PDF_PAGE_INVALID');
  const directory = await mkdtemp(join(tmpdir(), 'lap-demo-page-'));
  const input = join(directory, 'source.pdf');
  const prefix = join(directory, 'page');
  try {
    await writeFile(input, bytes, { mode: 0o600 });
    let info;
    try { info = await runFile(pdfinfo, [input], { timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true }); }
    catch { fail('DEMO_PDF_PAGE_COUNT_FAILED'); }
    const match = /^Pages:\s+(\d+)\s*$/m.exec(String(info.stdout ?? ''));
    const pageCount = Number(match?.[1] ?? 0);
    if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > MAX_PAGES) fail('DEMO_PDF_PAGE_LIMIT_EXCEEDED');
    if (pageNumber > pageCount) fail('DEMO_PDF_PAGE_NOT_FOUND');
    try {
      await runFile(pdftoppm, ['-f', String(pageNumber), '-l', String(pageNumber), '-r', '110', '-png', '-singlefile', input, prefix],
        { timeout: 25000, maxBuffer: 1024 * 1024, windowsHide: true });
    } catch { fail('DEMO_PDF_PAGE_RENDER_FAILED'); }
    const path = `${prefix}.png`;
    const metadata = await stat(path).catch(() => null);
    if (!metadata?.isFile() || metadata.size < 1 || metadata.size > MAX_PAGE_IMAGE_BYTES) fail('DEMO_PDF_PAGE_IMAGE_SIZE_INVALID');
    const png = await readFile(path);
    return { pageNumber, pageCount, png };
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
