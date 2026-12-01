import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { PilotBudget } from '../../scripts/lib/image-pilot-budget.mjs';
import { prepareGeneration, stageGeneration, promoteGeneration, sha256 } from '../../scripts/lib/image-pilot-generation.mjs';
import { PILOT_ID, PROFILE, SLOTS, SOURCE_NAMES, generationKey, displayPath, servePilot } from '../image-pilot/worker.js';

const oldChecksum = 'a'.repeat(32), newChecksum = 'b'.repeat(32);
function active(checksum) {
  return { checksum, profile: PROFILE, assets: Object.fromEntries(SLOTS.map(slot => {
    const extension = ['s','m'].includes(slot) ? 'webp' : 'jpg';
    const bytes = Buffer.from(`${checksum}:${slot}`);
    return [slot, { key: `${generationKey(checksum)}/${slot}.${extension}`, sha256: sha256(bytes) }];
  })) };
}
function state(checksum, generation = null) {
  return { imageId: PILOT_ID, source: { checksum, serial: checksum === oldChecksum ? 3 : 4,
    urls: Object.fromEntries(SLOTS.map(slot => [slot, `https://photos.smugmug.com/test/${PILOT_ID}/4/hash/${slot}/test.jpg`])) }, active: generation };
}
function fixture() {
  const objects = new Map();
  const store = { async put(key, bytes) { objects.set(key, Buffer.from(bytes)); }, async get(key) { return objects.get(key) || null; } };
  const cacheObjects = new Map();
  const cache = { async match(request) { return cacheObjects.get(request.url)?.clone(); }, async put(request, response) { cacheObjects.set(request.url, response.clone()); } };
  const env = { PILOT_TOKEN: 'test-token', PILOT_IMAGES: { async get(key) {
    const value = objects.get(key); return value ? { body: new Uint8Array(value), json: async () => JSON.parse(value) } : null;
  } }, SOURCE_FETCH: async () => new Response('fresh-jpeg', { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000' } }) };
  const request = (route, headers = {}, method = 'GET') => new Request('https://pilot.invalid' + route, { method, headers: { Authorization: 'Bearer test-token', ...headers } });
  const serve = (route, headers, method) => servePilot(request(route, headers, method), env, {}, cache);
  const set = current => store.put(`registry/${PILOT_ID}.json`, Buffer.from(JSON.stringify(current)));
  const install = async generation => { for (const slot of SLOTS) await store.put(generation.assets[slot].key, Buffer.from(`${generation.checksum}:${slot}`)); };
  return { objects, store, cacheObjects, env, serve, set, install };
}

test('private one-image scope and read-only methods are enforced before serving', async () => {
  const f = fixture();
  assert.equal((await f.serve('/state', { Authorization: '' })).status, 401);
  assert.equal((await f.serve('/img/i-another/s.jpg')).status, 404);
  assert.equal((await f.serve('/state', {}, 'POST')).status, 405);
});

test('missing WebP selects JPEG; unsafe origin and original-master URLs fail closed', async () => {
  const f = fixture(); const current = state(newChecksum); await f.set(current);
  assert.ok(displayPath(current, 's').endsWith('.jpg'));
  assert.equal((await f.serve(`/img/${PILOT_ID}/s.webp`)).status, 404);
  const jpeg = await f.serve(`/img/${PILOT_ID}/s.jpg`);
  assert.equal(jpeg.status, 200); assert.equal(jpeg.headers.get('Content-Type'), 'image/jpeg');
  for (const url of [`https://example.com/${PILOT_ID}/s.jpg`, `https://photos.smugmug.com/${PILOT_ID}/O/master.jpg`]) {
    current.source.urls.s = url; await f.set(current); assert.equal((await f.serve('/state')).status, 503);
  }
});

test('warm old byte cache cannot override latest source revision or force stale 304', async () => {
  const f = fixture(); const old = active(oldChecksum), updated = active(newChecksum);
  await f.install(old); await f.install(updated); await f.set(state(oldChecksum, old));
  const route = `/img/${PILOT_ID}/s.webp`;
  let response = await f.serve(route); const oldTag = response.headers.get('ETag');
  assert.equal(response.headers.get('X-K4-Pilot-Cache'), 'MISS');
  response = await f.serve(route); assert.equal(response.headers.get('X-K4-Pilot-Cache'), 'HIT');
  await f.set(state(newChecksum, old));
  response = await f.serve(route, { 'If-None-Match': oldTag }); assert.equal(response.status, 404);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal((await f.serve(`/img/${PILOT_ID}/s.jpg`)).status, 200);
  await f.set(state(newChecksum, updated));
  response = await f.serve(route, { 'If-None-Match': oldTag });
  assert.equal(response.status, 200); assert.equal(await response.text(), `${newChecksum}:s`);
  assert.equal(response.headers.get('Cache-Control'), 'private, max-age=0, must-revalidate');
  const newTag = response.headers.get('ETag'); assert.notEqual(newTag, oldTag);
  assert.equal((await f.serve(route, { 'If-None-Match': newTag })).status, 304);
  const head = await f.serve(route, {}, 'HEAD'); assert.equal(head.status, 200); assert.equal(await head.text(), '');
  assert.equal(f.cacheObjects.size, 2); // Old entry still exists; no cache-delete assumption.
});

test('JPEG endpoints retain JPEG after WebP is ready', async () => {
  const f = fixture(); const updated = active(newChecksum); await f.install(updated); await f.set(state(newChecksum, updated));
  const response = await f.serve(`/img/${PILOT_ID}/m.jpg`);
  assert.equal(response.status, 200); assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(response.headers.get('X-K4-Pilot-Source'), 'smugmug-jpeg');
});

test('incomplete uploads and a changed source cannot promote a generation', async () => {
  const f = fixture(); const updated = active(newChecksum); await f.set(state(newChecksum));
  await assert.rejects(promoteGeneration(updated, f.store), /incomplete/);
  await f.install(updated); await f.set(state(oldChecksum));
  await assert.rejects(promoteGeneration(updated, f.store), /Source changed/);
  await f.set(state(newChecksum)); await promoteGeneration(updated, f.store);
  assert.equal(JSON.parse((await f.store.get(`registry/${PILOT_ID}.json`)).toString()).active.checksum, newChecksum);
});

test('unexpected R2 loss preserves JPEG fallback without mislabeling a missing WebP', async () => {
  const f = fixture(); const updated = active(newChecksum); await f.set(state(newChecksum, updated));
  const jpeg = await f.serve(`/img/${PILOT_ID}/xl.jpg`);
  assert.equal(jpeg.status, 200); assert.equal(jpeg.headers.get('X-K4-Pilot-Source'), 'smugmug-jpeg');
  assert.equal(jpeg.headers.get('Content-Type'), 'image/jpeg');
  const webp = await f.serve(`/img/${PILOT_ID}/m.webp`);
  assert.equal(webp.status, 404); assert.equal(webp.headers.get('Cache-Control'), 'no-store');
});

test('conversion reservation cannot overspend and pending work survives restart and cycle reset', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'k4-pilot-ledger-'));
  const filename = path.join(directory, 'budget.sqlite');
  let first = new PilotBudget(filename, 2), second = new PilotBudget(filename, 2);
  try {
    assert.equal(first.reserve('one', '2026-11', { imageId: PILOT_ID }).acquired, true);
    assert.equal(second.reserve('one', '2026-11', {}).acquired, false);
    assert.equal(second.reserve('two', '2026-11', { imageId: PILOT_ID }).state, 'queued');
    assert.equal(second.status('2026-11').remaining, 0);
    first.finish('one', true);
    first.close(); second.close(); first = new PilotBudget(filename, 2); second = null;
    assert.equal(first.pending().length, 1);
    assert.equal(first.reserve('one', '2026-12', {}).state, 'complete');
    assert.equal(first.status('2026-12').remaining, 2);
    assert.equal(first.reserve('two', '2026-12', {}).state, 'running');
    first.finish('two', true); assert.equal(first.status('2026-12').remaining, 0);
    assert.equal(first.pending().length, 0);
  } finally { first?.close(); second?.close(); }
});

test('failed work consumes its reservation and cannot silently retry', () => {
  const budget = new PilotBudget(':memory:', 2);
  try {
    budget.reserve('failed', '2026-11', {}); budget.finish('failed', false);
    assert.equal(budget.status('2026-11').remaining, 0);
    assert.equal(budget.reserve('failed', '2026-12', {}).state, 'failed');
  } finally { budget.close(); }
});

test('S/M conversion preserves mapped dimensions; larger files remain exact JPEG bytes', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'k4-pilot-generation-'));
  const sizes = { ImageSizeSmall: [20,30], ImageSizeLarge: [40,60], ImageSizeXLarge: [50,70], ImageSizeX2Large: [60,80] };
  const snapshot = { imageKey: PILOT_ID, ownerVerified: true, freshness: { ArchivedMD5: oldChecksum, Serial: 3 }, downloads: {}, ownerSizes: {} };
  for (const [name,[width,height]] of Object.entries(sizes)) {
    const bytes = await sharp({ create: { width, height, channels: 3, background: '#754321' } }).jpeg().toBuffer();
    fs.writeFileSync(path.join(directory, `rTwWXgw-test-${name}.jpg`), bytes);
    snapshot.downloads[name] = { sha256: sha256(bytes) }; snapshot.ownerSizes[name] = { width,height };
  }
  fs.writeFileSync(path.join(directory, 'rTwWXgw-test.json'), JSON.stringify(snapshot));
  const generation = await prepareGeneration(directory, 'test');
  assert.equal(generation.assets.s.quality, 60); assert.equal(generation.assets.m.quality, 50);
  assert.deepEqual([generation.assets.m.width,generation.assets.m.height], [40,60]);
  for (const slot of ['l','xl','x2']) assert.equal(generation.assets[slot].sha256, snapshot.downloads[SOURCE_NAMES[slot]].sha256);
  const f = fixture(); await stageGeneration(generation, f.store);
  assert.equal(f.objects.size, 5); assert.ok([...f.objects.keys()].every(key => !key.endsWith('/s.jpg') && !key.endsWith('/m.jpg')));
  let called = false;
  fs.writeFileSync(path.join(directory, 'rTwWXgw-test-ImageSizeSmall.jpg'), 'corrupted');
  await assert.rejects(prepareGeneration(directory, 'test', () => { called = true; }), /integrity/);
  assert.equal(called, false);
});
