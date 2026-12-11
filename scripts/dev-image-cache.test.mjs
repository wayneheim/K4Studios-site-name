import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createDevImageCache, createDevImageMiddleware, publicImageRequest } from './lib/dev-image-cache.mjs';
import { patchNetlifyDevProxy } from './patch-netlify-dev-connections.mjs';

const bytes = Buffer.from([255, 216, ...Array(80).fill(42), 255, 217]);
const response = () => new Response(bytes, { headers: { 'Content-Type': 'image/jpeg', Age: '130259', 'Set-Cookie': 'never-forward=1' } });
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'k4-development-cache-'));
  await fs.mkdir(path.join(root, 'src/data'), { recursive: true });
  await fs.writeFile(path.join(root, 'src/data/imageDeliveryReady.json'), JSON.stringify({ galleries: ['Galleries/One', 'Galleries/Two'], eligibleImages: { 'i-one': [0], 'i-two': [0, 1], 'i-three': [1] } }));
  // Only this directly created, resolved temporary directory is removed.
  t.after(async () => { const real = await fs.realpath(root); assert.equal(real, root); assert.ok(real.startsWith(await fs.realpath(os.tmpdir()) + path.sep)); await fs.rm(real, { recursive: true, force: true }); });
  return { root, directory: path.join(root, '.cache/k4-public-images') };
}

test('public cache scope excludes restricted sizes, unknown images and non-image endpoints', () => {
  const ids = new Set(['i-one']);
  assert.equal(publicImageRequest('/img/i-one/s/name.webp?__k4delivery=old', ids).slot, 's');
  assert.equal(publicImageRequest('/img/i-one/name.jpg', ids).slot, 'l');
  for (const value of ['/img/i-one/xl.jpg', '/img/i-one/src.jpg', '/img/i-one/x2.jpg', '/img/i-other/s.jpg', '/__k4img/view', '/img/i-one/s/%2e%2e.jpg', '/img/i-one/O/master.jpg']) assert.equal(publicImageRequest(value, ids), null, value);
});

test('disk reuse survives a new cache instance; response data and size/query keys remain separate', async t => {
  const options = await fixture(t); let calls = 0;
  const fetcher = async (url, init) => { calls++; assert.equal(url.origin, 'https://www.k4studios.com'); assert.equal(init.headers.Cookie, undefined); assert.equal(init.headers.Authorization, undefined); assert.match(init.headers['User-Agent'], /K4-Cache-Warmer/); return response(); };
  const first = await createDevImageCache({ ...options, fetcher });
  assert.equal((await first.get('/img/i-one/s.jpg')).status, 'MISS');
  const restarted = await createDevImageCache({ ...options, fetcher });
  assert.equal((await restarted.get('/img/i-one/s.jpg')).status, 'HIT');
  await restarted.get('/img/i-one/m.jpg'); await restarted.get('/img/i-one/s.jpg?v=2');
  assert.equal(calls, 3);
  const status = await restarted.status(); assert.equal(status.upstreamRequestsAvoided, 1); assert.equal(status.upstreamRequests, 3);
});

test('concurrent fills share one upstream request across independently created adapters', async t => {
  const options = await fixture(t); let calls = 0;
  const fetcher = async () => { calls++; await new Promise(r => setTimeout(r, 30)); return response(); };
  const a = await createDevImageCache({ ...options, fetcher }), b = await createDevImageCache({ ...options, fetcher });
  const values = await Promise.all([a.get('/img/i-one/s.jpg'), a.get('/img/i-one/s.jpg'), b.get('/img/i-one/s.jpg')]);
  assert.equal(calls, 1); assert.ok(values.every(v => v.sha256 === values[0].sha256));
  const status = await a.status(); assert.equal(status.upstreamRequestsAvoided, 2); assert.equal(status.upstreamRequests, 1);
});

test('independent Node processes coordinate a cold fill through the shared disk lock', async t => {
  const options = await fixture(t);
  const code = `import {createDevImageCache} from ${JSON.stringify(new URL('./lib/dev-image-cache.mjs', import.meta.url).href)};
    const cache=await createDevImageCache({root:process.argv[1],fetcher:async()=>{await new Promise(r=>setTimeout(r,100));return new Response(new Uint8Array([255,216,42,255,217]),{headers:{'Content-Type':'image/jpeg'}});}});
    console.log((await cache.get('/img/i-one/s.jpg')).status);`;
  const run = promisify(execFile);
  const results = await Promise.all([1, 2].map(() => run(process.execPath, ['--input-type=module', '-e', code, options.root], { timeout: 20000, windowsHide: true })));
  assert.deepEqual(results.map(result => result.stdout.trim()).sort(), ['HIT', 'MISS']);
  assert.equal((await (await createDevImageCache(options)).status()).upstreamRequests, 1);
});

test('different cold images respect the concurrency limit and corrupted bodies are refetched', async t => {
  const options = await fixture(t); let active = 0, peak = 0, calls = 0;
  const cache = await createDevImageCache({ ...options, concurrency: 2, fetcher: async () => {
    calls++; active++; peak = Math.max(peak, active); await new Promise(r => setTimeout(r, 30)); active--; return response();
  } });
  await Promise.all(['one', 'two', 'three'].flatMap(id => ['s', 'm'].map(size => cache.get('/img/i-' + id + '/' + size + '.jpg'))));
  assert.equal(peak, 2); assert.equal(calls, 6);
  const names = (await fs.readdir(options.directory)).filter(name => /^[a-f0-9]{64}\.json$/.test(name));
  const name = names[0], meta = JSON.parse(await fs.readFile(path.join(options.directory, name), 'utf8'));
  await fs.writeFile(path.join(options.directory, name.replace(/\.json$/, '.body')), 'corrupt');
  assert.equal((await cache.get(meta.requestPath)).status, 'MISS'); assert.equal(calls, 7);
});

test('refreshing a gallery invalidates its images, including shared images, without fetching anything', async t => {
  const options = await fixture(t); let calls = 0; const cache = await createDevImageCache({ ...options, fetcher: async () => { calls++; return response(); } });
  for (const id of ['one', 'two', 'three']) await cache.get('/img/i-' + id + '/s.jpg');
  const result = await cache.refresh({ gallery: '/Galleries/One' }); assert.equal(result.invalidated, 2); assert.equal(calls, 3);
  assert.equal((await cache.get('/img/i-three/s.jpg')).status, 'HIT');
  await cache.get('/img/i-one/s.jpg'); await cache.get('/img/i-two/s.jpg'); assert.equal(calls, 5);
  await cache.clear(); assert.equal((await cache.status()).cachedImages, 0);
});

test('refresh during an in-flight fill prevents reuse of its old generation', async t => {
  const options = await fixture(t); let release, started, calls = 0; const gate = new Promise(r => { started = r; });
  const cache = await createDevImageCache({ ...options, fetcher: async () => { calls++; if (calls === 1) { started(); await new Promise(r => { release = r; }); } return response(); } });
  const old = cache.get('/img/i-one/s.jpg'); await gate; await cache.refresh({ imageId: 'i-one' }); release(); await old;
  assert.equal((await cache.get('/img/i-one/s.jpg')).status, 'MISS'); assert.equal(calls, 2);
});

test('failed origin responses never poison the cache; cold-fetch budget is enforced', async t => {
  const options = await fixture(t); let calls = 0;
  const cache = await createDevImageCache({ ...options, maxUpstreamRequests: 3, fetcher: async () => ++calls === 1 ? new Response('missing', { status: 404 }) : response() });
  await assert.rejects(cache.get('/img/i-one/s.jpg'), /404/); assert.equal((await cache.get('/img/i-one/s.jpg')).status, 'MISS');
  await cache.get('/img/i-two/s.jpg'); await assert.rejects(cache.get('/img/i-three/s.jpg'), /budget reached/); assert.equal(calls, 3);
  assert.equal((await cache.get('/img/i-one/s.jpg')).status, 'HIT');
});

test('capacity and TTL expire cached bodies without a recurring cleanup job', async t => {
  const options = await fixture(t); let calls = 0; const cache = await createDevImageCache({ ...options, maxBytes: bytes.length * 2, ttlMs: 10, fetcher: async () => { calls++; return response(); } });
  for (const id of ['one', 'two', 'three']) await cache.get('/img/i-' + id + '/s.jpg');
  assert.ok((await cache.status()).bodyBytes <= bytes.length * 2); assert.equal((await cache.status()).cachedImages, 2);
  await new Promise(r => setTimeout(r, 20)); await cache.get('/img/i-three/s.jpg'); assert.equal(calls, 4);
});

test('localhost middleware handles HEAD/304 locally and strips production Age and cookies', async t => {
  const options = await fixture(t); let calls = 0;
  const handler = await createDevImageMiddleware({ ...options, fetcher: async () => { calls++; return response(); } });
  const server = http.createServer((req, res) => { handler(req, res).then(handled => { if (!handled) { res.statusCode = 404; res.end(); } }); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => server.close(r)));
  const url = 'http://127.0.0.1:' + server.address().port + '/img/i-one/s.jpg';
  const first = await fetch(url); assert.equal(first.status, 200); assert.equal(first.headers.get('age'), null); assert.equal(first.headers.get('set-cookie'), null); await first.arrayBuffer();
  const second = await fetch(url, { headers: { 'If-None-Match': first.headers.get('etag') } }); assert.equal(second.status, 304);
  const head = await fetch(url, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal((await head.arrayBuffer()).byteLength, 0); assert.equal(calls, 1);
});

test('Netlify hook is idempotent and precedes image proxying and redirects', () => {
  const source = "const onRequest = async ({ api, edgeFunctionsProxy, env, functionsRegistry, functionsServer, imageProxy, proxy, rewriter, serverHandler, settings, siteInfo, }, req, res) => {\n return rewriter(req);\n};\n    primaryServer.on('upgrade', onUpgrade);";
  const patched = patchNetlifyDevProxy(source); assert.equal(patchNetlifyDevProxy(patched), patched);
  assert.ok(patched.indexOf('k4:development-image-cache') < patched.indexOf('return rewriter'));
  assert.throws(() => patchNetlifyDevProxy('unexpected new CLI version'), /changed/);
});
