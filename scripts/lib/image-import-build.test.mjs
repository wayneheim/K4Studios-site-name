import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import state from '../../netlify/lib/image-import-state.cjs';
import {prepareImageImports, auditImageImportBuild, sealImageImportRelease, acknowledgeImageImportRelease} from './image-import-build.mjs';

const image = id => ({id, galleries: ['Galleries/Test']});
const ready = {checksum: 'a'.repeat(32), variants: {s: {}, m: {}, l: {}, xl: {}, x2: {}}};
async function fixture(t, ids = ['i-known']) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'k4-image-import-test-'));
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('k4-image-import-test-'));
    await fs.rm(root, {recursive: true, force: true});
  });
  await fs.mkdir(path.join(root, 'src/data'), {recursive: true});
  await state.writeJson(path.join(root, state.INVENTORY), {version: 1, profile: 'test-profile', preparedIds: ids});
  await state.writeJson(path.join(root, state.PENDING), {version: 1, entries: []});
  await state.writeJson(path.join(root, 'src/data/imageDeliveryReady.json'), {enabled: true, images: Object.fromEntries(ids.map(id => [id, ready]))});
  const append = async (id, destination = 'src/data/Galleries/Test.mjs') => state.withImportStateLock(root, async () => {
    const pending = await state.readPending(root);
    await state.writeJson(path.join(root, state.PENDING), state.appendImports(pending, {addedIds: [id], source: 'src/data/Other/Photo-Shoots/Test.mjs', destination}));
  });
  const run = (options = {}) => prepareImageImports({root, runId: 'run-one', profile: 'test-profile', images: ids.map(image), prepare: async () => {throw Error('Cloud operations forbidden');}, ...options});
  const seal = async () => {
    const pipeline = {runId: 'run-one', status: 'passed', completedAt: new Date().toISOString()};
    await state.writeJson(path.join(root, '.netlify/build-pipeline.json'), pipeline);
    await sealImageImportRelease(root, pipeline);
  };
  return {root, append, run, seal};
}

test('unchanged builds, gallery moves, removed gallery images and re-imports trust known ImageKeys with zero cloud calls', async t => {
  const f = await fixture(t, ['i-known', 'i-deleted']);
  await f.append('i-known');
  const result = await f.run({images: [{id: 'i-known', galleries: ['Galleries/Another']}]});
  assert.equal(result.trustedImages, 1); assert.deepEqual(result.preparedNow, []); assert.equal(result.r2ListRequests, 0);
  assert.equal(result.eventIds.length, 1);
  assert.deepEqual((await state.readInventory(f.root)).preparedIds, ['i-known', 'i-deleted']);
  assert.equal((await state.readPending(f.root)).entries.length, 1, 'build alone does not acknowledge publication');
});
test('new IDs are deduplicated across galleries, verified once and reused even after an HTML build/deploy fails', async t => {
  const f = await fixture(t); await f.append('i-new'); await f.append('i-new', 'src/data/Galleries/Another.mjs');
  let calls = 0;
  const images = [image('i-known'), {id: 'i-new', galleries: ['Galleries/Test', 'Galleries/Another']}];
  const result = await f.run({images, prepare: async item => {calls++; assert.equal(item.id, 'i-new'); return {verified: true, readiness: ready};}});
  assert.equal(calls, 1); assert.deepEqual(result.preparedNow, ['i-new']); assert.equal(result.eventIds.length, 2);
  assert.equal((await state.readPending(f.root)).entries.length, 2);
  const retry = await f.run({images}); assert.deepEqual(retry.preparedNow, []); assert.equal(retry.trustedImages, 2);
});
test('failed new-image verification blocks publication, retains pending work and does not mark the ID prepared', async t => {
  const f = await fixture(t); await f.append('i-new');
  await assert.rejects(f.run({images: [image('i-new')], prepare: async () => ({verified: false, readiness: ready})}), /verification incomplete/);
  assert.deepEqual((await state.readInventory(f.root)).preparedIds, ['i-known']);
  assert.equal((await state.readPending(f.root)).entries.length, 1);
  await assert.rejects(auditImageImportBuild(f.root, 'run-one'), /no successful/);
});
test('partial success is durable when a later new import fails; retry prepares only the remaining ID', async t => {
  const f = await fixture(t); await f.append('i-one'); await f.append('i-two');
  const images = [image('i-one'), image('i-two')];
  await assert.rejects(f.run({images, prepare: async item => {if (item.id === 'i-two') throw Error('offline'); return {verified: true, readiness: ready};}}), /offline/);
  const calls = [];
  await f.run({images, prepare: async item => {calls.push(item.id); return {verified: true, readiness: ready};}});
  assert.deepEqual(calls, ['i-two']); assert.equal((await state.readPending(f.root)).entries.length, 2);
});
test('successful publication acknowledges only the build snapshot, preserving imports added while building', async t => {
  const f = await fixture(t); await f.append('i-known'); await f.run();
  await f.append('i-known', 'src/data/Galleries/Later.mjs'); await f.append('i-later');
  await f.seal(); const result = await acknowledgeImageImportRelease(f.root);
  assert.deepEqual(result, {acknowledged: 1, remaining: 2});
  assert.deepEqual((await state.readPending(f.root)).entries.map(entry => entry.imageId), ['i-known', 'i-later']);
  assert.deepEqual(await acknowledgeImageImportRelease(f.root), {acknowledged: 0, remaining: 2});
});
test('a failed or different build cannot acknowledge a previous successful release receipt', async t => {
  const f = await fixture(t); await f.append('i-known'); await f.run(); await f.seal();
  await state.writeJson(path.join(f.root, '.netlify/build-pipeline.json'), {runId: 'run-two', status: 'failed'});
  await assert.rejects(acknowledgeImageImportRelease(f.root), /does not match/);
  assert.equal((await state.readPending(f.root)).entries.length, 1);
});
test('new hidden/removed imports stay pending until eligible; an unlogged new ImageKey fails locally', async t => {
  const f = await fixture(t); await f.append('i-hidden');
  const result = await f.run(); assert.equal(result.deferredEventIds.length, 1);
  await f.seal(); assert.equal((await acknowledgeImageImportRelease(f.root)).remaining, 1);
  await assert.rejects(f.run({images: [image('i-unlogged')]}), /absent from the importer log/);
});
test('malformed/missing baseline, profile changes and concurrent preparation cannot silently bypass checks', async t => {
  const f = await fixture(t);
  await assert.rejects(f.run({profile: 'new-profile'}), /profile changed/);
  await fs.writeFile(path.join(f.root, '.netlify/image-imports/preparation.lock'), '');
  await assert.rejects(f.run(), /Another image-import build/);
  await fs.unlink(path.join(f.root, '.netlify/image-imports/preparation.lock'));
  await fs.writeFile(path.join(f.root, state.INVENTORY), '{}'); await assert.rejects(f.run(), /Invalid prepared-image/);
  await fs.unlink(path.join(f.root, state.INVENTORY)); await assert.rejects(f.run(), /ENOENT/);
});
test('Expedition pending destinations are rejected before network preparation', async t => {
  const f = await fixture(t);
  assert.deepEqual(state.appendImports({version: 1, entries: []}, {addedIds: ['i-expedition'], destination: 'src/data/Other/Expeditions/Test.mjs'}).entries, []);
  await f.append('i-expedition');
  await assert.rejects(f.run({images: [{id: 'i-expedition', galleries: ['Other/Expeditions/Test']}]}), /Expedition/);
});
test('a new unprepared import reaching gallery inputs during rendering blocks the final local audit', async t => {
  const f = await fixture(t); await f.run(); await f.append('i-duringBuild');
  await assert.rejects(auditImageImportBuild(f.root, 'run-one', {images: [image('i-known'), image('i-duringBuild')]}), /metadata missing: i-duringBuild/);
  assert.equal((await state.readPending(f.root)).entries.length, 1);
});
