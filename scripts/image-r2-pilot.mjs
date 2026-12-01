// Run the approved one-image replay in a private R2 bucket and isolated Worker.
// No production routes, Netlify publication, or Cloudflare Images calls.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { api } from './inspect-smugmug-owner.mjs';
import { PilotBudget } from './lib/image-pilot-budget.mjs';
import { prepareGeneration, stageGeneration, promoteGeneration, sha256 } from './lib/image-pilot-generation.mjs';
import { PILOT_ID, PROFILE, SLOTS, SOURCE_NAMES } from '../cloudflare-worker/image-pilot/worker.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = path.join(root, 'tmp/image-pilot');
const snapshots = path.join(root, 'tmp/smugmug-owner-tests');
const account = 'c5ae1f4fcace74d8a47cae50fc60a198';
const bucket = 'k4-image-pilot';
const script = 'k4-image-pilot';
const cycle = new Date().toISOString().slice(0, 7);
fs.mkdirSync(directory, { recursive: true });
let oauth;
let stage = 'initialization';

function oauthToken() {
  // Existing Wrangler OAuth, not inherited CLOUDFLARE_API_TOKEN.
  return fs.readFileSync(path.join(process.env.APPDATA, 'xdg.config/.wrangler/config/default.toml'), 'utf8')
    .match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];
}
async function cfRequest(suffix, options = {}) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/${suffix}`, {
    ...options, headers: { Authorization: `Bearer ${oauth}`, ...options.headers }, signal: AbortSignal.timeout(45000),
  });
  if (!response.ok && response.status !== 404) throw new Error(`Cloudflare HTTP ${response.status}`);
  return response;
}
async function cfJson(suffix, method = 'GET', body) {
  const r = await cfRequest(suffix, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
  const data = await r.json();
  if (r.status !== 404 && !data.success) throw new Error('Cloudflare API operation failed');
  return { status: r.status, result: data.result };
}
const store = {
  async put(key, bytes, contentType) {
    const r = await cfRequest(`r2/buckets/${bucket}/objects/${key.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'PUT', body: bytes, headers: { 'Content-Type': contentType, 'Cache-Control': 'private, max-age=0' },
    });
    if (!r.ok) throw new Error(`R2 write HTTP ${r.status}`);
  },
  async get(key) {
    const r = await cfRequest(`r2/buckets/${bucket}/objects/${key.split('/').map(encodeURIComponent).join('/')}`);
    return r.status === 404 ? null : Buffer.from(await r.arrayBuffer());
  },
};

async function main() {
  const lock = path.join(directory, 'publisher.lock');
  const lockFd = fs.openSync(lock, 'wx');
  fs.writeFileSync(lockFd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  let ledger;
  try {
    oauth = oauthToken();
    if (!oauth) throw new Error('Saved Wrangler login unavailable');
    stage = 'source freshness check';
    const image = (await api(`/api/v2/image/${PILOT_ID.slice(2)}`, true, { _verbosity: 3 })).body.Response.Image;
    const after = JSON.parse(fs.readFileSync(path.join(snapshots, 'rTwWXgw-after-republish.json')));
    if (image.ArchivedMD5 !== after.freshness.ArchivedMD5) throw new Error('Source changed since saved replacement; refresh snapshots before pilot');
    const link = image.Uris.ImageSizeDetails;
    const details = (await api(typeof link === 'string' ? link : link.Uri)).body.Response.ImageSizeDetails;
    if (!details.ImageSizeX2Large) details.ImageSizeX2Large = (await api(image.Uri + '!sizex2large')).body.Response.ImageSizeX2Large;
    const urls = Object.fromEntries(SLOTS.map(slot => [slot, details[SOURCE_NAMES[slot]].Url]));
    const source = { checksum: image.ArchivedMD5, serial: image.Serial, lastUpdated: image.LastUpdated, urls };

    stage = 'private bucket setup';
    const list = (await cfJson('r2/buckets')).result.buckets;
    if (!list.some(x => x.name === bucket)) await cfJson('r2/buckets', 'POST', { name: bucket });
    const secretPath = path.join(directory, 'worker-auth.json');
    const existing = await cfJson(`workers/scripts/${script}/settings`);
    if (existing.status !== 404 && !fs.existsSync(secretPath)) throw new Error('Pilot Worker exists without local ownership record');
    let token;
    if (fs.existsSync(secretPath)) token = JSON.parse(fs.readFileSync(secretPath)).token;
    else {
      token = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(secretPath, JSON.stringify({ token }) + '\n', { flag: 'wx', mode: 0o600 });
    }
    stage = 'isolated Worker deployment';
    const form = new FormData();
    form.set('metadata', new Blob([JSON.stringify({ main_module: 'worker.js', compatibility_date: '2026-11-29',
      bindings: [{ type: 'r2_bucket', name: 'PILOT_IMAGES', bucket_name: bucket }, { type: 'secret_text', name: 'PILOT_TOKEN', text: token }],
    })], { type: 'application/json' }));
    form.set('worker.js', new Blob([fs.readFileSync(path.join(root, 'cloudflare-worker/image-pilot/worker.js'))], { type: 'application/javascript+module' }), 'worker.js');
    const uploaded = await cfRequest(`workers/scripts/${script}`, { method: 'PUT', body: form });
    if (!uploaded.ok) throw new Error('Pilot Worker upload failed');
    const upload = await uploaded.json();
    if (!upload.success) throw new Error('Pilot Worker upload failed');
    await cfJson(`workers/scripts/${script}/subdomain`, 'POST', { enabled: true, previews_enabled: false });
    const subdomain = (await cfJson('workers/subdomain')).result.subdomain;
    const origin = `https://${script}.${subdomain}.workers.dev`;
    // A newly enabled workers.dev hostname can briefly return the previous route state.
    stage = 'isolated Worker readiness';
    let healthy = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const health = await fetch(origin + '/state', { signal: AbortSignal.timeout(15000) });
      await health.body?.cancel();
      if (health.status === 401) { healthy = true; break; }
      if (health.status === 200) throw new Error('Pilot endpoint unexpectedly allowed anonymous access');
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    if (!healthy) throw new Error('Pilot Worker is not ready');
    const evidence = { imageId: PILOT_ID, observedAt: new Date().toISOString(), worker: origin, bucket,
      scope: 'Private replay of previously captured before/after; one publisher; no production routes',
      conversionEngine: 'local sharp WebP effort 4', cloudflareTransformsUsed: 0, accountImagesAllowanceVerified: false,
      checks: [], generations: [] };
    const log = (check, details = {}) => { evidence.checks.push({ check, passed: true, ...details }); console.log(`PASS ${check}`); };
    async function fetchPilot(route, headers = {}, authorized = true) {
      return fetch(origin + route, { headers: { ...(authorized ? { Authorization: `Bearer ${token}` } : {}), ...headers }, signal: AbortSignal.timeout(30000) });
    }
    async function checkImage(route, expected, type, headers = {}) {
      const r = await fetchPilot(route, headers);
      assert.equal(r.status, 200); assert.ok(r.headers.get('Content-Type')?.startsWith(type));
      assert.equal(sha256(Buffer.from(await r.arrayBuffer())), expected);
      assert.equal(r.headers.get('Cache-Control'), 'private, max-age=0, must-revalidate');
      return { etag: r.headers.get('ETag'), cache: r.headers.get('X-K4-Pilot-Cache'), source: r.headers.get('X-K4-Pilot-Source'),
        colo: r.headers.get('cf-ray')?.split('-').at(-1) };
    }
    stage = 'initial JPEG fallback';
    const pointerKey = `registry/${PILOT_ID}.json`;
    await store.put(pointerKey, Buffer.from(JSON.stringify({ imageId: PILOT_ID, source, active: null })), 'application/json');
    assert.equal((await fetchPilot('/state', {}, false)).status, 401);
    assert.equal((await fetchPilot('/img/i-unapproved/s.jpg')).status, 404);
    log('Private Worker rejects unauthenticated and out-of-scope image requests');
    let state = await (await fetchPilot('/state')).json();
    assert.equal(state.ready, false); assert.ok(state.display.s.endsWith('.jpg'));
    await checkImage(state.display.s, after.downloads.ImageSizeSmall.sha256, 'image/jpeg');
    assert.equal((await fetchPilot(`/img/${PILOT_ID}/s.webp`)).status, 404);
    log('Cold delivery selects a current JPEG; absent WebP is not mislabeled JPEG');

    ledger = new PilotBudget(path.join(directory, 'conversion-ledger.sqlite'), 4);
    const prepared = {};
    for (const label of ['before-fullset', 'after-republish']) {
      stage = `prepare ${label}`;
      const snapshot = JSON.parse(fs.readFileSync(path.join(snapshots, `rTwWXgw-${label}.json`)));
      const checksum = snapshot.freshness.ArchivedMD5;
      const jobId = `${PILOT_ID}:${checksum}:${PROFILE}`;
      const reservation = ledger.reserve(jobId, cycle, { imageId: PILOT_ID, label, checksum });
      if (reservation.state === 'queued') throw new Error('Pilot free conversion budget exhausted; work saved as queued');
      if (reservation.state === 'failed' || reservation.state === 'running' && !reservation.acquired) throw new Error('Pilot reservation requires review');
      // Reuse validated local output on an explicitly rerun completed job; no reconversion.
      const saved = path.join(directory, `${checksum}-generation.json`);
      let active;
      if (reservation.state === 'complete') {
        if (!fs.existsSync(saved)) throw new Error('Completed generation manifest is missing');
        active = JSON.parse(fs.readFileSync(saved));
      } else {
        try {
          const generation = await prepareGeneration(snapshots, label);
          active = await stageGeneration(generation, store);
          fs.writeFileSync(saved, JSON.stringify(active, null, 2) + '\n');
          ledger.finish(jobId, true);
        } catch (error) { ledger.finish(jobId, false); throw error; }
      }
      prepared[checksum] = active;
      evidence.generations.push(active);
      log(`${label}: two approved WebPs and three unchanged larger JPEGs verified in R2`, {
        variants: Object.fromEntries(SLOTS.map(slot => [slot, { width: active.assets[slot].width, height: active.assets[slot].height, bytes: active.assets[slot].bytes, quality: active.assets[slot].quality }])) });
    }
    const before = JSON.parse(fs.readFileSync(path.join(snapshots, 'rTwWXgw-before-fullset.json')));
    const oldChecksum = before.freshness.ArchivedMD5;
    const oldActive = prepared[oldChecksum];
    const newActive = prepared[source.checksum];
    stage = 'historical generation replay';
    await store.put(pointerKey, Buffer.from(JSON.stringify({ imageId: PILOT_ID, source: { ...source, checksum: oldChecksum, serial: before.freshness.Serial }, active: oldActive })), 'application/json');
    const oldResponse = {};
    for (const slot of SLOTS) {
      const ext = ['s','m'].includes(slot) ? 'webp' : 'jpg';
      oldResponse[slot] = await checkImage(`/img/${PILOT_ID}/${slot}.${ext}`, oldActive.assets[slot].sha256, oldActive.assets[slot].contentType);
      let warm;
      for (let n = 0; n < 3; n++) {
        warm = await checkImage(`/img/${PILOT_ID}/${slot}.${ext}`, oldActive.assets[slot].sha256, oldActive.assets[slot].contentType);
        if (warm.cache === 'HIT') break;
      }
      assert.equal(warm.cache, 'HIT');
    }
    log('Historical revision is warm in the actual Worker Cache API at all five sizes', { locations: [...new Set(Object.values(oldResponse).map(x=>x.colo))] });
    stage = 'stale generation rejection';
    await store.put(pointerKey, Buffer.from(JSON.stringify({ imageId: PILOT_ID, source, active: oldActive })), 'application/json');
    state = await (await fetchPilot('/state')).json(); assert.equal(state.ready, false);
    const absent = await fetchPilot(`/img/${PILOT_ID}/s.webp`); assert.equal(absent.status, 404); assert.equal(absent.headers.get('Cache-Control'), 'no-store');
    await checkImage(state.display.s, after.downloads.ImageSizeSmall.sha256, 'image/jpeg', { 'If-None-Match': oldResponse.s.etag });
    log('Source change disables hot stale WebP and selects fresh JPEG while rebuild waits');
    stage = 'atomic generation promotion';
    await assert.rejects(promoteGeneration(oldActive, store), /Source changed/);
    await promoteGeneration(newActive, store);
    state = await (await fetchPilot('/state')).json(); assert.equal(state.ready, true);
    for (const slot of SLOTS) {
      const ext = ['s','m'].includes(slot) ? 'webp' : 'jpg';
      const response = await checkImage(`/img/${PILOT_ID}/${slot}.${ext}`, newActive.assets[slot].sha256, newActive.assets[slot].contentType, { 'If-None-Match': oldResponse[slot].etag });
      assert.notEqual(response.etag, oldResponse[slot].etag);
      const conditional = await fetchPilot(`/img/${PILOT_ID}/${slot}.${ext}`, { 'If-None-Match': response.etag });
      assert.equal(conditional.status, 304);
      const head = await fetch(origin + `/img/${PILOT_ID}/${slot}.${ext}`, { method: 'HEAD', headers: { Authorization: `Bearer ${token}` } });
      assert.equal(head.status, 200); assert.equal((await head.arrayBuffer()).byteLength, 0);
    }
    log('Promotion selects updated R2 bytes despite warm old caches; old ETags get 200, current ETags get 304; HEAD passes');
    await checkImage(`/img/${PILOT_ID}/s.jpg`, after.downloads.ImageSizeSmall.sha256, 'image/jpeg');
    log('Legacy JPEG address remains a direct 200 JPEG after WebP activation');
    const deployment = (await cfJson(`workers/scripts/${script}/deployments`)).result;
    evidence.deployment = deployment?.deployments?.[0]?.versions || deployment?.versions || null;
    evidence.budget = ledger.status(cycle);
    evidence.completedAt = new Date().toISOString();
    fs.writeFileSync(path.join(root, 'docs/image-r2-pilot-evidence-2026-11-29.json'), JSON.stringify(evidence, null, 2) + '\n');
    fs.writeFileSync(path.join(directory, 'viewer-config.json'), JSON.stringify({ origin, imageId: PILOT_ID }) + '\n');
    console.log('Pilot complete. No production image routes changed; Cloudflare transforms used: 0.');
  } finally {
    ledger?.close(); fs.closeSync(lockFd); fs.unlinkSync(lock);
  }
}
main().catch(error => {
  const safe = /^(Cloudflare HTTP \d+|Cloudflare API operation failed|R2 write HTTP \d+|Pilot .*|Source changed .*|Saved Wrangler login unavailable|Completed generation manifest is missing|Cannot promote incomplete generation|R2 read-back failed: [a-z0-9]+)$/.test(error.message)
    ? error.message : error.code === 'EEXIST' ? 'Pilot lock or output already exists; inspect it before retrying.' : error.name === 'AssertionError' ? 'A pilot verification assertion failed.' : 'Pilot operation failed; credentials and raw provider responses suppressed.';
  console.error(`${safe} Stage: ${stage}.`); process.exitCode = 1;
  if (error.name === 'AssertionError') console.error(JSON.stringify({ operator: error.operator,
    actual: typeof error.actual === 'number' ? error.actual : undefined,
    expected: typeof error.expected === 'number' ? error.expected : undefined }));
});
