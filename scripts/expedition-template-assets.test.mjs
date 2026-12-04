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

test('the existing cached Edge Functions retain the CDN host redirects without a Host-header predicate', () => {
  const config = toml.parse(fs.readFileSync('netlify.toml', 'utf8'));
  const routes = config.edge_functions.filter(route => route.function === 'smart-404-edge');
  assert.equal(routes.length, 5);
  for (const route of routes) {
    assert.equal(route.cache, 'manual');
    assert.equal(route.header, undefined);
  }
  const redirects=fs.readFileSync('public/_redirects','utf8').split(/\r?\n/).filter(line=>line&&!line.startsWith('#'));
  assert.equal(redirects[0],'https://k4studios.netlify.app/*  https://www.k4studios.com/:splat  301!');
  assert.equal(redirects[1],'http://k4studios.netlify.app/*  https://www.k4studios.com/:splat  301!');
});
