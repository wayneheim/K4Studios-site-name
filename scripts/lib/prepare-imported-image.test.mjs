import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {importedImagePreparer} from './prepare-imported-image.mjs';
import {IMAGE_PROFILE, IMAGE_SLOTS} from '../../cloudflare-worker/src/images/profiles.js';

function fixture() {
  const id = 'i-new', checksum = 'a'.repeat(32), objects = new Map(), requests = [];
  const assets = Object.fromEntries(IMAGE_SLOTS.map(size => {
    const webp = ['s', 'm', 'l'].includes(size), type = webp ? 'image/webp' : 'image/jpeg';
    const bytes = Buffer.from('verified fixture bytes: ' + size);
    const key = `${webp ? 'webp' : 'display'}/${id}/${checksum}/${IMAGE_PROFILE}/${size}/test.${webp ? 'webp' : 'jpg'}`;
    objects.set('k4-images/' + key, {bytes, type});
    if (webp) objects.set(`k4-public-display/img/${id}/${size}.webp`, {bytes, type});
    return [size, {key, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), width: 400, height: 300}];
  }));
  const pointer = {imageId: id, source: {checksum, serial: 1}, active: {checksum, serial: 1, profile: IMAGE_PROFILE, assets}};
  const client = {async request(suffix) {
    requests.push(suffix);
    assert.match(suffix, /^r2\/buckets\/(k4-images|k4-public-display)\/objects\//, 'exact object reads only');
    const [, bucket, key] = suffix.match(/^r2\/buckets\/([^/]+)\/objects\/(.+)$/);
    if (key === 'registry/' + id + '.json') return Response.json(pointer);
    const object = objects.get(bucket + '/' + key);
    return object ? new Response(object.bytes, {headers: {'Content-Type': object.type}}) : new Response(null, {status: 404});
  }};
  return {id, pointer, objects, requests, client, image: {id, galleries: ['Galleries/Test']}};
}
test('an imported ID already physically prepared elsewhere reuses verified private/public bytes without healing', async () => {
  const f = fixture();
  const prepare = importedImagePreparer({client: f.client, native: true, heal: async () => {throw Error('must not convert');}});
  const result = await prepare(f.image);
  assert.equal(result.verified, true); assert.equal(result.readiness.variants.l.format, 'webp');
  assert.equal(result.readiness.variants.xl.format, 'jpeg'); assert.equal(f.requests.length, 9);
});
test('a missing public derivative is repaired and byte-verified before the new ID is accepted', async () => {
  const f = fixture(), key = 'k4-public-display/img/i-new/m.webp', saved = f.objects.get(key);
  f.objects.delete(key); let heals = 0;
  const prepare = importedImagePreparer({client: f.client, native: true, heal: async ({item}) => {
    assert.equal(item.id, f.id); heals++; f.objects.set(key, saved);
  }});
  assert.equal((await prepare(f.image)).verified, true); assert.equal(heals, 1);
});
test('healer success cannot mask wrong bytes, wrong MIME, or an unpublished revision', async () => {
  for (const fault of ['bytes', 'mime', 'revision']) {
    const f = fixture(), key = 'k4-public-display/img/i-new/l.webp';
    if (fault === 'bytes') f.objects.get(key).bytes = Buffer.from('wrong bytes');
    if (fault === 'mime') f.objects.get(key).type = 'image/jpeg';
    if (fault === 'revision') f.pointer.active.serial = 0;
    const prepare = importedImagePreparer({client: f.client, native: true, heal: async () => ({state: 'ready'})});
    await assert.rejects(prepare(f.image), /not fully published and verified/);
  }
});
test('Expedition input is rejected before any R2 read', async () => {
  const f = fixture(), prepare = importedImagePreparer({client: f.client});
  await assert.rejects(prepare({...f.image, galleries: ['Other/Expeditions/Test']}), /Expedition/);
  assert.equal(f.requests.length, 0);
});
