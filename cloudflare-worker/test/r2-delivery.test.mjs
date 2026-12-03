import test from "node:test";
import assert from "node:assert/strict";
import { resolveR2Delivery } from "../src/images/r2-delivery.js";
import {imageAssetLocation} from '../src/images/profiles.js';
const checksum = "a".repeat(32),
  profile = "webp-s60-m50-v1",
  id = "i-test";
function setup() {
  const map = new Map(),
    cached = new Map();
  const assets = {};
  for (const slot of ["s", "m", "l", "xl", "x2"]) {
    const webp = ["s", "m"].includes(slot);
    const key = `${webp ? "webp" : "display"}/${id}/${checksum}/${profile}/${slot}.${webp ? "webp" : "jpg"}`;
    assets[slot] = { key, sha256: "b".repeat(64) };
    map.set(key, Buffer.from("stored-" + slot));
  }
  const state = {
    imageId: id,
    galleries: ["Galleries/Example"],
    source: {
      checksum,
      urls: Object.fromEntries(
        ["s", "m", "l", "xl", "x2"].map((slot) => [
          slot,
          `https://photos.smugmug.com/test/${id}/4/hash/${slot}/test.jpg`,
        ]),
      ),
    },
    active: { checksum, profile, assets },
  };
  map.set("registry/" + id + ".json", state);
  const bucket = {
    async get(key) {
      const data = map.get(key);
      return data
        ? {
            json: async () => data,
            body: new Uint8Array(
              data instanceof Buffer ? data : Buffer.alloc(0),
            ),
          }
        : null;
    },
  };
  const cache = {
    async match(req) {
      return cached.get(req.url)?.clone();
    },
    async put(req, res) {
      cached.set(req.url, res.clone());
    },
  };
  const env = { IMAGE_R2_ENABLED: "true", IMAGE_REGISTRY: bucket };
  const resolve = (size, format = "jpg", overrides = {}) =>
    resolveR2Delivery(
      new Request(`https://www.k4studios.com/img/${id}/${size}.${format}`),
      { canonicalImageId: id, size, format },
      { ...env, ...overrides },
      {},
      cache,
    );
  return { map, state, resolve, cached };
}
test("R2 serving is disabled without an explicit feature flag", async () => {
  const f = setup();
  assert.equal(
    await f.resolve("s", "webp", { IMAGE_R2_ENABLED: "false" }),
    null,
  );
});
test("S/M use explicit WebP; legacy JPEG stays on current source and larger files stay JPEG", async () => {
  const f = setup();
  let r = await f.resolve("s", "webp");
  assert.equal(r.response.headers.get("Content-Type"), "image/webp");
  assert.equal(await r.response.text(), "stored-s");
  r = await f.resolve("s", "jpg");
  assert.equal(r.response, null);
  assert.equal(r.revision, checksum);
  assert.equal(r.sourceUrls.length, 1);
  for (const slot of ["l", "xl", "x2", "src"]) {
    r = await f.resolve(slot);
    assert.equal(r.response.headers.get("Content-Type"), "image/jpeg");
    assert.ok((await r.response.text()).startsWith("stored-"));
  }
});
test("a warm cached old WebP is rejected as soon as the source checksum changes", async () => {
  const f = setup();
  await f.resolve("m", "webp");
  assert.equal(f.cached.size, 1);
  f.state.source.checksum = "c".repeat(32);
  const result = await f.resolve("m", "webp");
  assert.equal(result.response.status, 404);
  assert.equal(result.response.headers.get("Cache-Control"), "no-store");
  assert.equal(f.cached.size, 1);
});
test("missing R2 JPEG falls back but missing WebP never serves mislabeled JPEG", async () => {
  const f = setup();
  f.map.delete(f.state.active.assets.xl.key);
  let r = await f.resolve("xl");
  assert.equal(r.response, null);
  assert.equal(r.sourceUrls.length, 1);
  f.map.delete(f.state.active.assets.s.key);
  r = await f.resolve("s", "webp");
  assert.equal(r.response.status, 404);
});

test("serial-only replacements invalidate the old generation even when the original checksum is unchanged", async () => {
  const f = setup();
  f.state.source.serial = 3;
  f.state.active.serial = 3;
  const old = await f.resolve("s", "webp");
  assert.equal(old.response.status, 200);
  assert.equal(old.revision, checksum + "-r3");
  f.state.source.serial = 4;
  const pending = await f.resolve("s", "webp");
  assert.equal(pending.response.status, 404);
  assert.equal(pending.revision, checksum + "-r4");
  f.state.active.serial = 4;
  const ready = await f.resolve("s", "webp");
  assert.equal(ready.response.status, 200);
});
test("archive-only registry entries are not enrolled through requests", async () => {
  const f = setup();
  f.state.galleries = ["Other/Photo-Shoots/Archive"];
  assert.equal(await f.resolve("s"), null);
  assert.equal((await f.resolve("s", "webp")).response.status, 404);
});
test('L promotion replaces a warm JPEG with WebP while legacy L.jpg falls back and XL stays unchanged', async () => {
  const f=setup();
  assert.equal((await f.resolve('l')).response.headers.get('Content-Type'),'image/jpeg');
  assert.equal((await f.resolve('l','webp')).response.status,404);
  const xl=f.state.active.assets.xl.key;
  f.state.active.profile='webp-s60-m50-l75-v2';
  const key=`webp/${id}/${checksum}/webp-s60-m50-l75-v2/l.webp`;
  f.state.active.assets.l={key,sha256:'c'.repeat(64)};f.map.set(key,Buffer.from('new-L-WebP'));
  let result=await f.resolve('l','webp');
  assert.equal(result.response.headers.get('Content-Type'),'image/webp');
  assert.equal(await result.response.text(),'new-L-WebP');
  result=await f.resolve('l','jpg');assert.equal(result.response,null);assert.equal(result.sourceUrls.length,1);
  assert.equal((await f.resolve('xl')).response.headers.get('Content-Type'),'image/jpeg');
  assert.equal(f.state.active.assets.xl.key,xl);
  assert.equal((await f.resolve('m','webp')).response.status,200);
  f.state.source.checksum='d'.repeat(32);
  assert.equal((await f.resolve('l','webp')).response.status,404,'freshness overrides warm WebP bytes');
});

test('named R2 assets serve clean bytes while JPG fallback retains the original same-size source URL',async()=>{
  const f=setup();
  const source=`https://photos.smugmug.com/Example/${id}/2/token/S/_HF26695-Edit-S.jpg`;
  const location=imageAssetLocation(id,checksum,profile,'s',source);
  f.state.source.urls.s=source;
  f.state.active.assets.s={...f.state.active.assets.s,...location};
  f.map.set(location.key,Buffer.from('named-source-WebP'));
  const webp=await f.resolve('s','webp');
  assert.equal(webp.response.status,200);assert.equal(await webp.response.text(),'named-source-WebP');
  const jpeg=await f.resolve('s','jpg');
  assert.equal(jpeg.response,null);assert.deepEqual(jpeg.sourceUrls,[source]);
});
