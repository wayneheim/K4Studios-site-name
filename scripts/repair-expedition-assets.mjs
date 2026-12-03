import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createImageCloudflareClient } from './lib/image-cloudflare-client.mjs';
import { expeditionAssetOrigin, pinExpeditionAssets } from './lib/expedition-template-assets.mjs';
import { renderGallery, renderIndex } from '../cloudflare-worker/src/expeditions/render.js';

const root = process.cwd();
const folder = path.join(root, 'tmp/expedition-asset-repair');
const preparedFile = path.join(folder, 'prepared.json');
const client = createImageCloudflareClient(root); // Saved Wrangler OAuth only.
const objectPath = key => 'r2/buckets/k4-expeditions-live/objects/' + key.split('/').map(encodeURIComponent).join('/');
async function read(key) {
  const response = await client.request(objectPath(key));
  assert.equal(response.status, 200, 'Missing Expedition object: ' + key);
  return response.json();
}
async function put(key, body, type) {
  const response = await client.request(objectPath(key), {
    method: 'PUT', headers: { 'Content-Type': type,
      'Cache-Control': 'public, max-age=0, s-maxage=60, must-revalidate' }, body,
  });
  assert.ok(response.ok, 'Expedition upload failed: ' + key);
  await response.body?.cancel();
}

if (!process.argv.includes('--publish')) {
  const origin = expeditionAssetOrigin(process.argv[process.argv.indexOf('--asset-origin') + 1]);
  const before = await read('revision.json');
  const previousTemplates = await read('refresh/templates.json');
  const templates = pinExpeditionAssets(previousTemplates, origin);
  const galleries = await Promise.all(Object.keys(before.pages).map(slug =>
    read('revisions/' + (before.galleries?.[slug] || before.revision) + '/data/' + slug + '.json')));
  const contentHash = crypto.createHash('sha256').update(JSON.stringify({ galleries, templates })).digest('hex');
  const revision = contentHash.slice(0, 20), objects = [];
  for (const gallery of galleries) {
    for (let page = 1; page <= Math.max(1, Math.ceil(gallery.images.length / 24)); page++) {
      objects.push({ key: 'Other/Expeditions/' + gallery.slug + (page > 1 ? '/pages/' + page : '') + '/index.html',
        body: renderGallery(templates.galleries[gallery.slug], gallery, page, revision), type: 'text/html; charset=utf-8' });
    }
    objects.push({ key: 'data/' + gallery.slug + '.json', body: JSON.stringify(gallery), type: 'application/json' });
  }
  objects.push({ key: 'Other/Expeditions/index.html', body: renderIndex(templates.index, galleries, revision), type: 'text/html; charset=utf-8' });
  const assets = new Set();
  for (const object of objects.filter(item => item.type.startsWith('text/html'))) {
    for (const match of object.body.matchAll(/(?:src|href|component-url|renderer-url)="(https:\/\/[^" ]+\/_astro\/[^" ]+)"/g)) assets.add(match[1]);
    assert.ok(!/(?<![\w:/.\-])\/_astro\//.test(object.body), 'Unpinned build asset: ' + object.key);
  }
  await Promise.all([...assets].map(async url => {
    const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20000) });
    assert.equal(response.status, 200, 'Retained deployment asset unavailable: ' + url);
    assert.match(response.headers.get('content-type') || '', /css|javascript/, 'Unexpected asset response: ' + url);
  }));
  const next = { ...before, revision, contentHash,
    galleries: Object.fromEntries(galleries.map(gallery => [gallery.slug, revision])), publishedAt: new Date().toISOString() };
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(preparedFile, JSON.stringify({ before, next, previousTemplates, templates, objects, origin }));
  console.log(JSON.stringify({ prepared: true, revision, origin, htmlPages: objects.filter(item => item.type.startsWith('text/html')).length, assetsChecked: assets.size }));
} else {
  const prepared = JSON.parse(fs.readFileSync(preparedFile, 'utf8'));
  assert.equal((await read('revision.json')).revision, prepared.before.revision, 'Expedition content changed; prepare again.');
  assert.deepEqual(await read('refresh/templates.json'), prepared.previousTemplates, 'Saved templates changed; prepare again.');
  for (let offset = 0; offset < prepared.objects.length; offset += 4) {
    await Promise.all(prepared.objects.slice(offset, offset + 4).map(object =>
      put('revisions/' + prepared.next.revision + '/' + object.key, object.body, object.type)));
  }
  assert.equal((await read('revision.json')).revision, prepared.before.revision, 'Content changed while staging; original pointer retained.');
  await put('refresh/templates.json', JSON.stringify(prepared.templates), 'application/json');
  await put('revision.json', JSON.stringify(prepared.next), 'application/json');
  assert.equal((await read('revision.json')).revision, prepared.next.revision);
  const receipt = { publishedAt: new Date().toISOString(), revision: prepared.next.revision,
    previousRevision: prepared.before.revision, assetOrigin: prepared.origin, workerDeployed: false, schedulesChanged: false };
  fs.writeFileSync(path.join(folder, 'receipt.json'), JSON.stringify(receipt, null, 2));
  console.log(JSON.stringify(receipt));
}
