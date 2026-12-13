import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, posix } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const defaultExecFile = promisify(execFile);
const MAX_XML_BYTES = 10 * 1024 * 1024;
const MAX_SCHEMA_FILE_BYTES = 5 * 1024 * 1024;
const MAX_BUNDLE_BYTES = 20 * 1024 * 1024;
const MAX_BUNDLE_FILES = 50;
const MAX_SCHEMA_PATH = 240;
const SCHEMA_LOCATION = /\bschemaLocation\s*=\s*(["'])(.*?)\1/gs;

function asBuffer(value) { return Buffer.isBuffer(value) ? value : Buffer.from(value ?? ''); }

export function normalizeSchemaPath(input) {
  if (typeof input !== 'string' || !input || input.length > MAX_SCHEMA_PATH || input.includes('\\') || input.includes('\0')) {
    throw new Error('XSD_BUNDLE_PATH_INVALID');
  }
  if (input.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(input) || input.includes('?') || input.includes('#')) {
    throw new Error('XSD_BUNDLE_PATH_MUST_BE_LOCAL');
  }
  const normalized = posix.normalize(input);
  if (normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized !== input || input.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('XSD_BUNDLE_PATH_TRAVERSAL');
  }
  if (!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(normalized) || !/\.xsd$/i.test(normalized)) {
    throw new Error('XSD_BUNDLE_PATH_INVALID');
  }
  return normalized;
}

function inspectSchemaReferences(path, bytes) {
  const source = bytes.toString('utf8');
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('XSD_BUNDLE_DTD_FORBIDDEN');
  // xml:base can silently rebase otherwise-relative schemaLocation values to local or remote resources.
  if (/\bxml:base\s*=/i.test(source)) throw new Error('XSD_BUNDLE_XML_BASE_FORBIDDEN');
  const references = [];
  SCHEMA_LOCATION.lastIndex = 0;
  for (const match of source.matchAll(SCHEMA_LOCATION)) {
    const location = match[2].trim();
    if (!location) throw new Error('XSD_BUNDLE_SCHEMA_LOCATION_EMPTY');
    if (location.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(location) || location.includes('?') || location.includes('#') || location.includes('\\')) {
      throw new Error('XSD_BUNDLE_EXTERNAL_REFERENCE_FORBIDDEN');
    }
    const resolved = normalizeSchemaPath(posix.normalize(posix.join(posix.dirname(path), location)));
    references.push(resolved);
  }
  return references;
}

export function prepareXsdBundle({ files, rootSchemaPath }) {
  if (!Array.isArray(files) || files.length < 1 || files.length > MAX_BUNDLE_FILES) throw new Error('XSD_BUNDLE_FILE_COUNT_INVALID');
  const root = normalizeSchemaPath(rootSchemaPath);
  const byPath = new Map();
  let total = 0;
  for (const file of files) {
    if (!file || typeof file !== 'object') throw new Error('XSD_BUNDLE_FILE_INVALID');
    const path = normalizeSchemaPath(file.path);
    if (byPath.has(path)) throw new Error('XSD_BUNDLE_DUPLICATE_PATH');
    const bytes = asBuffer(file.content);
    if (!bytes.length || bytes.length > MAX_SCHEMA_FILE_BYTES) throw new Error('XSD_BUNDLE_FILE_SIZE_INVALID');
    total += bytes.length;
    if (total > MAX_BUNDLE_BYTES) throw new Error('XSD_BUNDLE_TOTAL_SIZE_INVALID');
    byPath.set(path, bytes);
  }
  if (!byPath.has(root)) throw new Error('XSD_BUNDLE_ROOT_NOT_FOUND');

  const graph = new Map();
  for (const [path, bytes] of byPath) graph.set(path, inspectSchemaReferences(path, bytes));
  for (const [path, references] of graph) {
    for (const reference of references) if (!byPath.has(reference)) throw new Error(`XSD_BUNDLE_DEPENDENCY_MISSING:${path}:${reference}`);
  }
  return { rootSchemaPath: root, files: [...byPath].map(([path, content]) => ({ path, content })), totalBytes: total, dependencyCount: [...graph.values()].flat().length };
}

async function writeBundle(dir, files) {
  for (const file of files) {
    const target = join(dir, ...file.path.split('/'));
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    await writeFile(target, file.content, { mode: 0o600, flag: 'wx' });
  }
}

export async function validateXmlAgainstXsd({ xml, xsd, schemaFiles, rootSchemaPath, execFileImpl = defaultExecFile }) {
  const xmlBytes = asBuffer(xml);
  if (!xmlBytes.length || xmlBytes.length > MAX_XML_BYTES) throw new Error('XML_VALIDATION_INPUT_SIZE_INVALID');
  let bundle;
  if (schemaFiles !== undefined) bundle = prepareXsdBundle({ files: schemaFiles, rootSchemaPath });
  else {
    const xsdBytes = asBuffer(xsd);
    if (!xsdBytes.length || xsdBytes.length > MAX_SCHEMA_FILE_BYTES) throw new Error('XSD_VALIDATION_SCHEMA_SIZE_INVALID');
    bundle = prepareXsdBundle({ files: [{ path: 'schema.xsd', content: xsdBytes }], rootSchemaPath: 'schema.xsd' });
  }
  const dir = await mkdtemp(join(tmpdir(), 'logistics-xsd-'));
  const xmlPath = join(dir, 'shipment.xml');
  const schemaPath = join(dir, ...bundle.rootSchemaPath.split('/'));
  try {
    await writeBundle(dir, bundle.files);
    await writeFile(xmlPath, xmlBytes, { mode: 0o600, flag: 'wx' });
    try {
      await execFileImpl('xmllint', ['--nonet', '--noout', '--schema', schemaPath, xmlPath], { timeout: 5000, maxBuffer: 65536, windowsHide: true });
      return { valid: true, validator: 'libxml2-xmllint', network_access: false, schema_file_count: bundle.files.length, dependency_count: bundle.dependencyCount };
    } catch (error) {
      const e = new Error('ASYCUDA_XML_SCHEMA_VALIDATION_FAILED');
      e.details = { validator: 'libxml2-xmllint', message: String(error?.stderr ?? error?.message ?? '').slice(0, 2000) };
      throw e;
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export async function validateXsdSchema({ xsd, execFileImpl = defaultExecFile }) {
  const xsdBytes = asBuffer(xsd);
  if (!xsdBytes.length || xsdBytes.length > MAX_SCHEMA_FILE_BYTES) throw new Error('XSD_VALIDATION_SCHEMA_SIZE_INVALID');
  const dir = await mkdtemp(join(tmpdir(), 'logistics-xsd-schema-'));
  const xsdPath = join(dir, 'schema.xsd');
  try {
    await writeFile(xsdPath, xsdBytes, { mode: 0o600, flag: 'wx' });
    try {
      await execFileImpl('xmllint', ['--nonet', '--noout', xsdPath], { timeout: 5000, maxBuffer: 65536, windowsHide: true });
      return { valid: true, validator: 'libxml2-xmllint', network_access: false };
    } catch (error) {
      const e = new Error('XSD_SCHEMA_INVALID');
      e.details = { message: String(error?.stderr ?? error?.message ?? '').slice(0, 2000) };
      throw e;
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export async function validateXsdBundle({ files, rootSchemaPath, execFileImpl = defaultExecFile }) {
  const bundle = prepareXsdBundle({ files, rootSchemaPath });
  const dir = await mkdtemp(join(tmpdir(), 'logistics-xsd-bundle-'));
  try {
    await writeBundle(dir, bundle.files);
    const rootPath = join(dir, ...bundle.rootSchemaPath.split('/'));
    try {
      await execFileImpl('xmllint', ['--nonet', '--noout', rootPath], { timeout: 10000, maxBuffer: 65536, windowsHide: true });
      return { valid: true, validator: 'libxml2-xmllint', network_access: false, root_schema_path: bundle.rootSchemaPath, schema_file_count: bundle.files.length, dependency_count: bundle.dependencyCount, total_bytes: bundle.totalBytes };
    } catch (error) {
      const e = new Error('XSD_BUNDLE_INVALID');
      e.details = { message: String(error?.stderr ?? error?.message ?? '').slice(0, 2000) };
      throw e;
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
}
