import test from 'node:test';
import assert from 'node:assert/strict';
import { controlDevelopmentTestRequests } from './lib/dev-test-requests.mjs';

async function fixture(options) {
  let handler;
  const counts = await controlDevelopmentTestRequests({ route: async (_, fn) => { handler = fn; } }, options);
  const run = async (url, type = 'fetch') => { let outcome; await handler({ request: () => ({ url: () => url, resourceType: () => type }), abort: async () => { outcome = 'blocked'; }, fulfill: async response => { outcome = response; }, fallback: async () => { outcome = 'live'; } }); return outcome; };
  return { run, counts };
}
test('default layout tests use placeholders and suppress analytics and acquisition, including fetch preloads', async () => {
  const { run, counts } = await fixture();
  assert.equal((await run('https://www.k4studios.com/img/i-one/s.jpg')).contentType, 'image/svg+xml');
  assert.equal((await run('https://photos.smugmug.com/image.jpg', 'image')).contentType, 'image/svg+xml');
  for (const path of ['/__k4e', '/__k4img/view', '/__k4track/event', '/edge-event', '/track', '/_state']) assert.equal((await run('https://edge.k4studios.com' + path)).status, 204);
  assert.equal(await run('http://localhost:8888/_astro/gallery.js'), 'live');
  assert.equal(counts.imagesBlocked, 2); assert.equal(counts.trackingBlocked, 6);
});
test('real-image verification allows only explicitly listed photographs', async () => {
  const url = 'https://www.k4studios.com/img/i-one/s.webp'; const { run, counts } = await fixture({ images: 'live', allowImages: [url] });
  assert.equal(await run(url, 'image'), 'live'); assert.notEqual(await run(url + '?new=1', 'image'), 'live');
  assert.equal((await run('https://edge.k4studios.com/__k4e')).status, 204);
  assert.equal(counts.imagesAllowed, 1);
});
