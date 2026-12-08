import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureDataset } from './helpers/gallery-editor-batch-fixture.mjs';
import { swapFixture } from './helpers/gallery-data-swapper-fixture.mjs';
import { buildDataSwapRequest, createSwapperDraft, saveDataSwap } from '../src/utils/galleryDataSwapper.mjs';

test('two-sided swaps persist every exchanged field in one physical write and preserve image identity', async () => {
  const api = swapFixture();
  const [a, b] = api.records.map(createSwapperDraft);
  const fields = ['title', 'description', 'alt', 'keywords', 'story', 'notes'];
  const pair = { a: { ...a }, b: { ...b } };
  for (const field of fields) [pair.a[field], pair.b[field]] = [b[field], a[field]];
  const request = buildDataSwapRequest(fixtureDataset, pair, api.records);
  let requests = 0;
  await saveDataSwap(request, async (url, options) => {
    requests++;
    const response = await api.handler({ httpMethod: 'POST', body: options.body });
    return new Response(response.body, { status: response.statusCode });
  });
  const saved = await api.readRecords();
  for (const [index, original] of [[0, b], [1, a]]) {
    const normalized = createSwapperDraft(saved[index]);
    for (const field of fields) assert.deepEqual(normalized[field], original[field]);
    for (const field of ['id', 'src', 'srcX2', 'sortOrder', 'visibility', 'customFutureField']) {
      assert.deepEqual(saved[index][field], api.records[index][field]);
    }
  }
  assert.deepEqual(saved[2], api.records[2]);
  assert.equal(requests, 1);
  assert.deepEqual(api.writes, [api.galleryPath]);
});

test('one swapped field does not overwrite unrelated metadata', () => {
  const api = swapFixture();
  const [a, b] = api.records.map(createSwapperDraft);
  [a.story, b.story] = [b.story, a.story];
  const request = buildDataSwapRequest(fixtureDataset, { a, b }, api.records);
  assert.deepEqual(request.edits.map(edit => edit.patch), [{ story: 'Story 2' }, { story: 'Story 1' }]);
  assert.throws(() => buildDataSwapRequest(fixtureDataset, { a, b: a }, api.records), /different images/);
});

test('a missing second image rejects the whole swap before writing the first', async () => {
  const api = swapFixture();
  const [a, b] = api.records.map(createSwapperDraft);
  [a.title, b.title] = [b.title, a.title];
  const request = buildDataSwapRequest(fixtureDataset, { a, b }, api.records);
  request.edits[1].id = 'missing-image';
  const response = await api.handler({ httpMethod: 'POST', body: JSON.stringify(request) });
  assert.equal(response.statusCode, 404);
  assert.deepEqual(api.writes, []);
  assert.deepEqual(await api.readRecords(), api.records);
});

test('a partial or unverified success is never reported as a saved swap', async () => {
  const request = { edits: [{ id: 'a' }, { id: 'b' }] };
  for (const result of [{ ok: true }, { verified: true, savedIds: ['a'] }]) {
    await assert.rejects(saveDataSwap(request, async () => new Response(JSON.stringify(result))), /did not confirm both images/);
  }
  await assert.rejects(saveDataSwap(request, async () => new Response(JSON.stringify({ error: 'Save rejected' }), { status: 409 })), /Save rejected/);
});
