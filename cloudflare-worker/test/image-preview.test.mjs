import test from "node:test";
import assert from "node:assert/strict";
import { createImagePreviewWorker } from "../src/images/preview-worker.js";

test("public draft image service cannot expose registry, jobs, objects, writes, or X2", async () => {
  let calls = 0;
  const worker = createImagePreviewWorker({ async fetch() { calls++; return new Response("image"); } });
  for (const [path, method, status] of [["/objects/registry/i-test.json","GET",404],["/manager/jobs","GET",404],["/img/i-test/s.webp","PUT",405],["/img/i-test/x2.jpg","GET",404],["/img/i-test/x2/title.jpg","HEAD",404]]) {
    assert.equal((await worker.fetch(new Request("https://preview.invalid"+path,{method}),{},{})).status,status);
  }
  assert.equal(calls,0);
});

test("preview delivery disables analytics and public X2 while enabling read-only R2 selection", async () => {
  let actual;
  const worker = createImagePreviewWorker({ async fetch(request,env) { actual=env; return new Response("image", {headers:{"Content-Type":"image/webp"}}); } });
  const r = await worker.fetch(new Request("https://preview.invalid/img/i-test/m.webp"),{IMAGE_R2_X2_ENABLED:"true",ANALYTICS_ENABLED:"true"},{});
  assert.equal(actual.IMAGE_R2_ENABLED,"true");
  assert.equal(actual.IMAGE_R2_X2_ENABLED,"false");
  assert.equal(actual.ANALYTICS_ENABLED,"false");
  assert.equal(r.headers.get("X-Robots-Tag"),"noindex, nofollow");
  assert.equal(r.headers.get("Content-Type"),"image/webp");
});
test('test management controls require their own administrator password', async () => {
  const worker = createImagePreviewWorker();
  const env = {IMAGE_PREVIEW_ADMIN_PASSWORD:'isolated-test-password'};
  assert.equal((await worker.fetch(new Request('https://preview.invalid/__k4stats'),env,{})).status,401);
  const response = await worker.fetch(new Request('https://preview.invalid/__k4stats',{headers:{Authorization:'Basic '+btoa('admin:isolated-test-password')}}),env,{});
  assert.equal(response.status,200);
  assert.match(await response.text(),/image-manager-open/);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
});
