import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');

test('XML profile draft validates the same camelCase XSD property it populates', () => {
  assert.match(js, /body\.xsdStorageObjectKey=state\.lastXsdBundle\?\.root_storage_object_key/);
  assert.match(js, /if\(!body\.xsdStorageObjectKey\)return;/);
  assert.doesNotMatch(js, /if\(!body\.xsd_storage_object_key\)/);
});

test('XML profile draft keeps the XSD bundle manifest under the service contract key', () => {
  assert.match(js, /body\.xsdBundleManifestObjectKey=state\.lastXsdBundle\?\.manifest_storage_object_key/);
});
