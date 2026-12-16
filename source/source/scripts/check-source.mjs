import { readdir } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { spawnSync } from 'node:child_process';

const roots = ['src', 'public', 'test', 'scripts'];
const extensions = new Set(['.mjs', '.js', '.cjs']);
const ignored = new Set(['node_modules', '.git', 'coverage', 'dist']);
const files = [];
async function walk(path) {
  let entries;
  try { entries = await readdir(path, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const entry of entries) {
    if (ignored.has(entry.name)) continue;
    const full = join(path, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (entry.isFile() && extensions.has(extname(entry.name))) files.push(full);
  }
}
for (const root of roots) await walk(root);
files.sort();
let failed = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failed++;
    process.stderr.write(`\nSYNTAX ERROR: ${file}\n${result.stderr || result.stdout}`);
  }
}
console.log(`Syntax checked ${files.length} JavaScript files; ${failed} failed.`);
if (failed) process.exitCode = 1;
