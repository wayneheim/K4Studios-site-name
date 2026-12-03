import test from 'node:test';
import assert from 'node:assert/strict';
import { createBatchFixture, tenEdits, batchEvent } from './helpers/gallery-editor-batch-fixture.mjs';

test('one Save All request persists and reads back every record in a ten-image metadata/year batch', async () => {
  const api = createBatchFixture();
  const response = await api.handler(batchEvent(tenEdits()));
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(JSON.parse(response.body).verified, true);
  assert.equal(JSON.parse(response.body).savedIds.length, 10);
  const records = await api.readRecords();
  const registry = api.readRegistry();
  for (let index = 0; index < 10; index++) {
    assert.equal(records[index].alt, `Saved alt ${index + 1}`);
    assert.deepEqual(records[index].keywords, ['new', `chapter-${index + 1}`]);
    assert.equal(registry.series[records[index].id].yearCreated, `${2010 + index}`);
    assert.equal(records[index].customFutureField, 'preserve me');
    assert.equal(records[index].srcX2, 'https://example.test/original-X2.jpg');
  }
  assert.equal(records[10].alt, 'Old alt 11');
  assert.deepEqual(api.writes.sort(), [api.galleryPath, api.registryPath].sort());
});

test('a missing last image fails the entire batch before any physical write', async () => {
  const api = createBatchFixture();
  const edits = tenEdits();
  edits[9].id = 'missing-image';
  const response = await api.handler(batchEvent(edits));
  assert.equal(response.statusCode, 404);
  assert.deepEqual(api.writes, []);
  assert.equal((await api.readRecords())[0].alt, 'Old alt 1');
});

test('invalid pricing leaves every dataset record and registry value unchanged', async () => {
  const api = createBatchFixture();
  const before = [...api.files];
  const edits = tenEdits();
  edits[9].registryRequests.push({ action: 'setArtistProof', imageId: edits[9].id, data: { tier: 'chronicle', size: '11" x 17"', proof: { printed: 0, sold: 1 } } });
  const response = await api.handler(batchEvent(edits));
  assert.equal(response.statusCode, 400, response.body);
  assert.deepEqual([...api.files], before);
  assert.deepEqual(api.writes, []);
});

test('metadata-only batches write the gallery once and leave the registry unchanged', async () => {
  const api = createBatchFixture();
  const before = api.files.get(api.registryPath);
  const edits = tenEdits().map(edit => ({ ...edit, registryRequests: [] }));
  const response = await api.handler(batchEvent(edits));
  assert.equal(response.statusCode, 200);
  assert.equal((await api.readRecords())[9].alt, 'Saved alt 10');
  assert.equal(api.files.get(api.registryPath), before);
  assert.deepEqual(api.writes, [api.galleryPath]);
});

test('pricing-only batch saves counts, exclusions and APs without rewriting gallery data', async () => {
  const api = createBatchFixture();
  const edit = tenEdits()[0];
  edit.patch = {};
  edit.registryRequests[0].excludeSizes = { chronicle: ['20" x 24"'] };
  edit.registryRequests.push({ action: 'setEditionData', imageId: edit.id, data: { tier: 'chronicle', printedBySize: { '11" x 17"': 2 }, soldBySize: { '11" x 17"': 1 } } });
  edit.registryRequests.push({ action: 'setArtistProof', imageId: edit.id, data: { tier: 'chronicle', size: '11" x 17"', proof: { printed: 1, sold: 0, price: 250, availableForSale: false, reserved: 1, designation: 'AP' } } });
  const response = await api.handler(batchEvent([edit]));
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(api.writes, [api.registryPath]);
  const edition = api.readRegistry().series[edit.id].editionData.chronicle;
  assert.equal(edition.printedBySize['11" x 17"'], 2);
  assert.equal(edition.soldBySize['11" x 17"'], 1);
  assert.equal(edition.artistProofsBySize['11" x 17"'].price, 250);
});
