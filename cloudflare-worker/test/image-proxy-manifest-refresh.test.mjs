import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import proxy from '../k4-image-proxy.js';
import { getReleaseDataUrls } from '../../scripts/lib/release-data-urls.mjs';

const oldManifestUrl = 'https://www.k4studios.com/image-manifest.json?v=20261204-restored-677a1a59a032';
const manifest = JSON.parse(fs.readFileSync(new URL('../../public/image-manifest.json', import.meta.url)));

test('an imported image loads with an older manifest still in the CDN cache', async () => {
  const previousFetch = globalThis.fetch;
  const previousCaches = globalThis.caches;
  const requests = [];
  const pending = [];
  globalThis.caches = { default: {
    async match(request) {
      return request.url === oldManifestUrl ? Response.json({}) : undefined;
    },
    async put() {},
  } };
  globalThis.fetch = async input => {
    const url = String(input.url || input);
    requests.push(url);
    if (url.startsWith('https://www.k4studios.com/image-manifest.json')) {
      return Response.json(manifest);
    }
    if (url.startsWith('https://photos.smugmug.com/')) {
      return new Response('photo-bytes', { headers: { 'Content-Type': 'image/jpeg' } });
    }
    throw new Error('Unexpected fetch: ' + url);
  };
  try {
    for (const id of ['i-gPdCB7R', 'i-JwPHbxK', 'i-t8L7vRk', 'i-CDWDNGQ', 'i-jF6NGMV', 'i-xNB7ZSk']) {
      const response = await proxy.fetch(
        new Request(`https://www.k4studios.com/img/${id}/s.jpg`),
        { ANALYTICS_ENABLED: 'false' },
        { waitUntil(promise) { pending.push(promise); } },
      );
      assert.equal(response.status, 200, id);
      assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
      assert.equal(await response.text(), 'photo-bytes');
      assert.ok(requests.some(url => url === 'https://photos.smugmug.com' + manifest[id].s), id);
    }
    assert.equal(requests.filter(url => url.includes('/image-manifest.json')).length, 1);
    assert.ok(!requests.includes(oldManifestUrl));
    await Promise.all(pending);
  } finally {
    globalThis.fetch = previousFetch;
    globalThis.caches = previousCaches;
  }
});

test('site release purges the exact versioned data URLs used by the image proxy', () => {
  const urls = getReleaseDataUrls();
  const worker = fs.readFileSync(new URL('../k4-image-proxy.js', import.meta.url), 'utf8');
  for (const name of ['MANIFEST_URL', 'IMAGE_ID_MAP_URL']) {
    const url = worker.match(new RegExp(`const ${name} = "([^"]+)";`))[1];
    assert.ok(urls.includes(url), `${name} must be purged including its query`);
  }
  assert.ok(urls.includes('https://www.k4studios.com/image-manifest.json'));
  assert.ok(urls.includes('https://www.k4studios.com/pricingConfig.json'));
  assert.equal(new Set(urls).size, urls.length);
});
