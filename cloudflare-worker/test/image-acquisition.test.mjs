import test from 'node:test';
import assert from 'node:assert/strict';
import { handleImageView } from '../src/images/acquisition.js';
const origin = 'https://test.invalid', gallery = 'Galleries/Example';
function fixture() {
  const objects = new Map([['manager/eligible.json', { galleries: [gallery], images: { 'i-test': [0] } }]]);
  let counter = 0;
  const etags = new Map();
  const bucket = {
    async get(key) { return objects.has(key) ? { etag: etags.get(key), json: async () => objects.get(key) } : null; },
    async put(key, body, { onlyIf } = {}) {
      if (onlyIf?.etagDoesNotMatch === '*' && objects.has(key)) return null;
      if (onlyIf?.etagMatches && onlyIf.etagMatches !== etags.get(key)) return null;
      objects.set(key, JSON.parse(body)); etags.set(key, String(++counter)); return { etag: String(counter) };
    },
  };
  const env = { IMAGE_ACQUISITION_ENABLED: 'true', IMAGE_VIEW_ORIGINS: origin, IMAGE_REGISTRY: bucket };
  const call = (body = {}, headers = {}, overrides = {}) => handleImageView(new Request(origin + '/__k4img/view', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ imageId: 'i-test', gallery, surface: 'chapter', size: 'l', loaded: true, visible: true, ...body }),
  }), { ...env, ...overrides });
  return { call, objects, env };
}
test('concurrent genuine views create one durable single-image job', async () => {
  const f = fixture();
  const responses = await Promise.all(Array.from({ length: 10 }, () => f.call()));
  assert.ok(responses.every(r => [200,202].includes(r.status)));
  const jobs = [...f.objects.entries()].filter(([key]) => key.startsWith('manager/jobs/'));
  assert.equal(jobs.length, 1); assert.equal(jobs[0][1].kind, 'acquire'); assert.equal(jobs[0][1].imageId, 'i-test');
  assert.equal((await Promise.all(responses.map(r => r.json()))).filter(r => r.queued).length, 1);
});
test('preloads, warmers, grid, slideshow, small sizes, archives and unknown IDs cannot enroll', async () => {
  const f = fixture();
  for (const [body, headers] of [
    [{surface:'grid'},{}], [{surface:'slideshow'},{}], [{size:'m'},{}], [{visible:false},{}], [{loaded:false},{}],
    [{gallery:'Other/Archive'},{}], [{imageId:'i-unknown'},{}], [{},{Purpose:'prefetch'}], [{},{'User-Agent':'K4-cache-warmer'}], [{},{'User-Agent':'Googlebot'}],
  ]) assert.ok([200,202].includes((await f.call(body,headers)).status));
  assert.equal([...f.objects.keys()].filter(k => k.startsWith('manager/jobs/')).length, 0);
  assert.equal((await f.call({}, {Origin:'https://evil.invalid'})).status,403);
  assert.equal((await f.call({}, {}, {IMAGE_ACQUISITION_ENABLED:'false'})).status,404);
});
test('ready images and failure cooldown avoid duplicate acquisition work', async () => {
  const f = fixture(); await f.call();
  const key = [...f.objects.keys()].find(k => k.startsWith('manager/jobs/'));
  f.objects.get(key).state = 'failed';
  f.objects.delete(key.replace('manager/jobs/','manager/pending/'));
  assert.equal((await (await f.call()).json()).state,'failed');
  const assets = Object.fromEntries(['s','m','l','xl','x2'].map(slot => [slot,{sha256:'a'.repeat(64),key:`${['s','m','l'].includes(slot)?'webp':'display'}/i-test/${'a'.repeat(32)}/webp-s60-m50-l75-v2/${slot}.${['s','m','l'].includes(slot)?'webp':'jpg'}`} ]));
  f.objects.set('registry/i-test.json',{imageId:'i-test',source:{checksum:'a'.repeat(32),serial:2},active:{checksum:'a'.repeat(32),serial:2,profile:'webp-s60-m50-l75-v2',assets}});
  assert.equal((await (await f.call()).json()).state,'ready');
});
