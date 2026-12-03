import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import toml from '@iarna/toml';
import { expeditionAssetOrigin, pinExpeditionAssets } from './lib/expedition-template-assets.mjs';

const origin = 'https://6b0f966f2599b6beef83eb08--k4studios.netlify.app';
test('saved pages and nested templates retain CSS and island assets across site builds', () => {
  const original = { galleries: { example: { pages: { 1: {
    html: '<link href="/_astro/gallery.css"><script src="/_astro/page.js"></script>',
    like: '<astro-island component-url="/_astro/Like.js" renderer-url="/_astro/client.js">',
    photo: 'https://photos.smugmug.com/album/i-Test/M/photo.jpg',
  } } } }, index: { cards: ['<img src="/images/logo.png">'] } };
  const pinned = pinExpeditionAssets(original, origin);
  assert.equal(pinned.galleries.example.pages[1].html, `<link href="${origin}/_astro/gallery.css"><script src="${origin}/_astro/page.js"></script>`);
  assert.equal(pinned.galleries.example.pages[1].like, `<astro-island component-url="${origin}/_astro/Like.js" renderer-url="${origin}/_astro/client.js">`);
  assert.equal(pinned.galleries.example.pages[1].photo, original.galleries.example.pages[1].photo);
  assert.deepEqual(pinned.index, original.index);
  assert.deepEqual(pinExpeditionAssets(pinned, origin), pinned);
  assert.ok(original.galleries.example.pages[1].html.includes('"/_astro/'));
});
test('only immutable deployment origins are accepted', () => {
  assert.equal(expeditionAssetOrigin(origin + '/'), origin);
  for (const value of ['https://www.k4studios.com', 'https://k4studios.netlify.app',
    'https://main--k4studios.netlify.app', 'http://' + new URL(origin).host,
    origin + '/assets', origin + '?query=1', 'https://example.com']) {
    assert.throws(() => expeditionAssetOrigin(value));
  }
});

test('staging requests bypass Edge Functions so the host redirect handles every page', () => {
  const config = toml.parse(fs.readFileSync('netlify.toml', 'utf8'));
  const routes = config.edge_functions.filter(route => route.function === 'smart-404-edge');
  assert.equal(routes.length, 5);
  for (const route of routes) {
    const matches = new RegExp(route.header.host);
    for (const staging of ['k4studios.netlify.app', 'k4studios.netlify.app:443']) assert.equal(matches.test(staging), false);
    for (const host of ['www.k4studios.com', 'k4studios.com', 'localhost:8888',
      '127.0.0.1:8888', 'deploy-preview-12--k4studios.netlify.app', new URL(origin).host]) {
      assert.equal(matches.test(host), true, host);
    }
  }
});
