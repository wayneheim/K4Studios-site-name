import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/analytics/worker.js";
import {
  handleImageManagerRequest,
  nextFreshnessReview,
} from "../src/analytics/images/route.js";
import { renderImageManagerControl } from "../src/analytics/images/renderer.js";

const origin = "https://edge.k4studios.com";
test('authoritative pending completion overrides stale running history',async()=>{
 const f=setup(),id='aaaaaaaa-1111-1111-1111-111111111111';
 f.data.set('manager/jobs/'+id+'.json',{id,state:'running',createdAt:'2026-11-30T00:00:00Z'});
 f.data.set('manager/pending/'+id+'.json',{id,state:'completed',createdAt:'2026-11-30T00:00:00Z'});
 const summary=await (await f.call('summary')).json();assert.equal(summary.jobs.length,1);assert.equal(summary.jobs[0].state,'completed');
});
test('attention names current held images and galleries, excluding resolved and archive-only failures',async()=>{
 const f=setup();f.data.get('manager/status.json').progress.failed=1;
 f.data.set('manager/cloud/state.json',{readyIds:['i-fixed'],failed:{'i-held':'Source derivative is watermarked','i-fixed':'Old failure','i-archive':'Outside named scope'}});
 f.data.set('manager/cloud/catalog.json',{galleries:['gallery-a'],images:{'i-held':[0],'i-fixed':[0]}});
 const summary=await(await f.call('summary')).json();assert.deepEqual(summary.attention,[{imageId:'i-held',reason:'Source derivative is watermarked',gallery:'gallery-a',galleryLabel:'Gallery A',imageUrl:'https://www.k4studios.com/gallery-a/i-held'}]);
});
test('rechecking a held image queues only that image and deduplicates pending requests',async()=>{
 const f=setup();f.data.set('manager/cloud/state.json',{readyIds:[],failed:{'i-held':'Source derivative is watermarked'}});
 f.data.set('manager/cloud/catalog.json',{galleries:['gallery-a'],images:{'i-held':[0]}});
 const first=await f.call('retry',{imageId:'i-held'});assert.equal(first.status,202);const {job}=await first.json();
 assert.equal(job.kind,'acquire');assert.equal(job.imageId,'i-held');assert.equal(job.gallery,'gallery-a');assert.equal(job.freeOnly,true);
 const duplicate=await(await f.call('retry',{imageId:'i-held'})).json();assert.equal(duplicate.alreadyQueued,true);assert.equal(duplicate.job.id,job.id);
 assert.equal((await f.call('retry',{imageId:'i-archive'})).status,409);
 assert.equal((await f.call('retry',{imageId:'not-an-image'})).status,400);
 f.data.set('manager/cloud/state.json',{readyIds:['i-held'],failed:{}});assert.equal((await(await f.call('retry',{imageId:'i-held'})).json()).alreadyQueued,true,'a ready flag without physical assets must not hide the repair');
});
function setup() {
  const data = new Map([
    [
      "manager/catalog.json",
      { galleries: [{ id: "gallery-a", label: "Gallery A" }] },
    ],
    [
      "manager/status.json",
      {
        progress: { total: 2, ready: 1, queued: 1, failed: 0 },
        galleries: [
          {
            id: "gallery-a",
            label: "Gallery A",
            lastScanAt: "2026-11-01T00:00:00.000Z",
            requiredConversions: 2,
          },
        ],
      },
    ],
  ]);
  const store = {
    async get(key) {
      return data.has(key) ? { json: async () => data.get(key) } : null;
    },
    async put(key, value) {
      data.set(key, JSON.parse(value));
      return {etag:key};
    },
    async list({ prefix }) {
      return {
        objects: [...data.keys()]
          .filter((key) => key.startsWith(prefix))
          .map((key) => ({ key })),
      };
    },
  };
  const request = (path, body, headers = {}) =>
    new Request(origin + "/__k4stats/images/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const call = (path, body, headers) =>
    handleImageManagerRequest(request(path, body, headers), {
      IMAGE_REGISTRY: store,
    });
  return { data, store, call, request };
}
test("image manager routes stay behind the existing Stats administrator gate", async () => {
  const f = setup();
  const r = await worker.fetch(
    f.request("summary"),
    { ANALYTICS_PASSWORD: "test-only", IMAGE_REGISTRY: f.store },
    {},
  );
  assert.equal(r.status, 401);
});
test("review confirmation resets the reminder without scanning or modifying gallery scan dates", async () => {
  const f = setup();
  assert.equal((await (await f.call("summary")).json()).review.due, true);
  assert.equal((await f.call("review", { completed: true })).status, 200);
  const result = await (await f.call("summary")).json();
  assert.equal(result.review.due, false);
  assert.equal(result.galleries[0].lastScanAt, "2026-11-01T00:00:00.000Z");
  assert.equal(result.jobs.length, 0);
});
test("three-month reminder clamps month ends rather than rolling into a fourth month", () => {
  assert.equal(
    nextFreshnessReview("2026-11-30T12:00:00Z"),
    "2027-02-28T12:00:00.000Z",
  );
  assert.equal(
    nextFreshnessReview("2027-01-31T12:00:00Z"),
    "2027-04-30T12:00:00.000Z",
  );
});
test("gallery scans and approved batches persist separate free-only jobs", async () => {
  const f = setup();
  assert.equal((await f.call("scan", { gallery: "missing" })).status, 400);
  assert.equal((await f.call("scan", { gallery: "gallery-a" })).status, 202);
  assert.equal((await f.call("batch", { gallery: "gallery-a" })).status, 400);
  assert.equal(
    (await f.call("batch", { gallery: "gallery-a", approved: true })).status,
    202,
  );
  const result = await (await f.call("summary")).json();
  assert.equal(result.jobs.length, 2);
  assert.ok(result.jobs.every((j) => j.freeOnly && j.state === "queued"));
  assert.equal(result.budget.cloudflareRemaining, null);
  assert.equal(result.budget.cloudflareVerified, false);
});
test("cross-site writes and oversized or invalid commands are rejected", async () => {
  const f = setup();
  assert.equal(
    (
      await f.call(
        "review",
        { completed: true },
        { Origin: "https://example.com" },
      )
    ).status,
    403,
  );
  assert.equal((await f.call("review", { completed: false })).status, 400);
  assert.equal(
    (
      await f.call("batch", {
        gallery: "gallery-a",
        approved: true,
        extra: "x".repeat(2500),
      })
    ).status,
    413,
  );
});
test("popup has separate explicit actions, placeholders, and no embedded credentials", () => {
  const html = renderImageManagerControl();
  assert.match(html, /Mark my review complete/);
  assert.match(html, /Choose a gallery/);
  assert.match(html, /Scan selected gallery/);
  assert.match(html, /Prepare selected gallery/);
  assert.match(html, /showModal/);
  assert.doesNotMatch(
    html,
    /oauth_token|SMUGMUG_ACCESS_TOKEN|CLOUDFLARE_API_TOKEN/,
  );
});
