import test from "node:test";
import assert from "node:assert/strict";
import stage from "../src/images/staging-worker.js";
import crypto from 'node:crypto';
import {imageAssetLocation,IMAGE_PROFILE} from '../src/images/profiles.js';

function fixture() {
  const objects = new Map();
  let version = 0;
  const bucket = {
    async delete(key) { objects.delete(key); },
    async get(key) {
      const record = objects.get(key);
      return record
        ? {
            etag: record.etag,
            body: new Uint8Array(record.bytes),
            json: async () => JSON.parse(record.bytes.toString()),
          }
        : null;
    },
    async put(key, value, options = {}) {
      if (
        options.onlyIf &&
        objects.get(key)?.etag !== options.onlyIf.etagMatches
      )
        return null;
      const bytes = Buffer.from(
        value instanceof ArrayBuffer ? new Uint8Array(value) : value,
      );
      const object = { bytes, etag: String(++version) };
      objects.set(key, object);
      return object;
    },
    async list({ prefix }) {
      return {
        objects: [...objects.keys()]
          .filter((key) => key.startsWith(prefix))
          .map((key) => ({ key })),
      };
    },
  };
  const env = { IMAGE_STAGE_TOKEN: "stage-test-only", IMAGE_REGISTRY: bucket };
  const call = (path, method = "GET", body, authorized = true) =>
    stage.fetch(
      new Request("https://stage.invalid" + path, {
        method,
        headers: authorized ? { Authorization: "Bearer stage-test-only" } : {},
        ...(body === undefined ? {} : { body }),
      }),
      env,
      {},
    );
  return { objects, bucket, call };
}

test("private native transfers enforce authentication and image-only object paths", async () => {
  const f = fixture();
  assert.equal(
    (await f.call("/objects/manager/status.json", "GET", undefined, false))
      .status,
    401,
  );
  assert.equal(
    (await f.call("/objects/audio/customer.mp3", "PUT", "data")).status,
    403,
  );
  assert.equal(
    (
      await f.call(
        "/objects/display/i-test/" + "a".repeat(32) + "/webp-s60-m50-v1/s.jpg",
        "PUT",
        "data",
      )
    ).status,
    403,
  );
});

test("native R2 transport preserves bytes and rejects malformed metadata", async () => {
  const f = fixture();
  const key =
    "/objects/webp/i-test/" + "a".repeat(32) + "/webp-s60-m50-v1/s.webp";
  const bytes = Buffer.from([82, 73, 70, 70, 0, 1, 2]);
  assert.equal((await f.call(key, "PUT", bytes)).status, 204);
  const result = await f.call(key);
  assert.equal(result.headers.get("Content-Type"), "image/webp");
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes);
  assert.equal(
    (await f.call("/objects/registry/i-test.json", "PUT", "{broken")).status,
    400,
  );
  assert.equal(
    (
      await f.call(
        "/objects/manager/status.json",
        "PUT",
        JSON.stringify({ ready: 1 }),
      )
    ).status,
    204,
  );
});

test('private transfers accept preserved source basenames in isolated size folders',async()=>{
  const f=fixture(),id='i-test',checksum='a'.repeat(32);
  for(const slot of ['s','m','l','xl','x2']) {
    const name=`_HF26695-Edit-${slot.toUpperCase()}.jpg`;
    const asset=imageAssetLocation(id,checksum,IMAGE_PROFILE,slot,`https://photos.smugmug.com/Example/${id}/1/token/${slot.toUpperCase()}/${name}`);
    const path='/objects/'+asset.key.split('/').map(encodeURIComponent).join('/');
    assert.equal((await f.call(path,'PUT',Buffer.from('fixture '+slot))).status,204);
    const response=await f.call(path);
    assert.equal(await response.text(),'fixture '+slot);
    assert.equal(response.headers.get('Content-Type'),['s','m','l'].includes(slot)?'image/webp':'image/jpeg');
    assert.equal((await f.call(path,'DELETE')).status,403);
  }
});
test('retired L deletion requires active current-revision WebP and verified bytes, and rejects other sizes',async()=>{
 const f=fixture(),checksum='a'.repeat(32),profile='webp-s60-m50-l75-v2';
 const old=`display/i-test/${checksum}/webp-s60-m50-v1/l.jpg`,key=`webp/i-test/${checksum}/${profile}/l.webp`;
 await f.bucket.put(old,'old-jpeg');
 assert.equal((await f.call('/objects/'+old,'DELETE')).status,409);
 const bytes=Buffer.from('replacement-webp');
 const assets=Object.fromEntries(['s','m','l','xl','x2'].map(slot=>[slot,{key:`${['s','m','l'].includes(slot)?'webp':'display'}/i-test/${checksum}/${profile}/${slot}.${['s','m','l'].includes(slot)?'webp':'jpg'}`,sha256:'b'.repeat(64)}]));
 const pointer={imageId:'i-test',source:{checksum,serial:4},active:{checksum,serial:4,profile,assets}};
 await f.bucket.put('registry/i-test.json',JSON.stringify(pointer));
 assert.equal((await f.call('/objects/'+old,'DELETE')).status,409,'missing replacement');
 await f.bucket.put(key,bytes);
 assert.equal((await f.call('/objects/'+old,'DELETE')).status,409,'wrong hash');
 pointer.active.assets.l.sha256=crypto.createHash('sha256').update(bytes).digest('hex');
 await f.bucket.put('registry/i-test.json',JSON.stringify(pointer));
 assert.equal((await f.call('/objects/'+old.replace('/l.jpg','/xl.jpg'),'DELETE')).status,403);
 assert.equal((await f.call('/objects/'+key,'DELETE')).status,403);
 assert.equal((await f.call('/objects/'+old,'DELETE')).status,204);
 assert.equal(await f.bucket.get(old),null);assert.ok(await f.bucket.get(key));
});

test("job claims use conditional writes and cannot claim a completed job again", async () => {
  const f = fixture(),
    id = "12345678-1234-1234-1234-123456789012";
  await f.bucket.put(
    "manager/jobs/" + id + ".json",
    JSON.stringify({ id, state: "queued", kind: "scan" }),
  );
  assert.equal(
    (
      await f.call(
        "/manager/jobs/" + id,
        "POST",
        JSON.stringify({ state: "running", claimId: id }),
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.call(
        "/manager/jobs/" + id,
        "POST",
        JSON.stringify({ state: "running" }),
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.call(
        "/manager/jobs/" + id,
        "POST",
        JSON.stringify({ state: "completed", claimId: id, result: "8 checked" }),
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.call(
        "/manager/jobs/" + id,
        "POST",
        JSON.stringify({ state: "running" }),
      )
    ).status,
    409,
  );
  assert.equal((await (await f.call("/manager/jobs")).json()).jobs.length, 0);
});
test('expired runner leases can be reclaimed and reject the previous owner', async () => {
  const f = fixture(), id = 'aaaaaaaa-1111-1111-1111-111111111111',
    oldClaim = 'bbbbbbbb-1111-1111-1111-111111111111', nextClaim = 'cccccccc-1111-1111-1111-111111111111';
  const key = 'manager/jobs/' + id + '.json';
  await f.bucket.put('manager/pending/' + id + '.json', JSON.stringify({id,state:'running',claimId:oldClaim,leaseUntil:'2020-01-01T00:00:00Z'}));
  assert.equal((await (await f.call('/manager/jobs')).json()).jobs.length,1);
  const update = body => f.call('/manager/jobs/' + id,'POST',JSON.stringify(body));
  assert.equal((await update({state:'running',claimId:nextClaim})).status,200);
  assert.equal((await update({state:'completed',claimId:oldClaim})).status,409);
  assert.equal((await update({state:'running',claimId:nextClaim})).status,200);
  assert.equal((await (await f.call('/manager/jobs')).json()).jobs.length,0);
  assert.equal((await update({state:'completed',claimId:nextClaim})).status,200);
});
test('terminal queue state survives a history write failure and repairs on polling',async()=>{
 const f=fixture(),id='dddddddd-1111-1111-1111-111111111111',claimId='eeeeeeee-1111-1111-1111-111111111111';
 const pending='manager/pending/'+id+'.json',history='manager/jobs/'+id+'.json';
 await f.bucket.put(pending,JSON.stringify({id,state:'queued'}));
 const original=f.bucket.put;let fail=true;
 f.bucket.put=async(key,value,options)=>{if(key===history&&JSON.parse(value).state==='completed'&&fail)throw Error('Simulated history failure');return original(key,value,options);};
 const update=state=>f.call('/manager/jobs/'+id,'POST',JSON.stringify({state,claimId}));
 assert.equal((await update('running')).status,200);
 assert.equal((await update('completed')).status,200);
 assert.equal((await (await f.bucket.get(pending)).json()).state,'completed');
 assert.equal((await (await f.call('/manager/jobs')).json()).jobs.length,0);
 fail=false;await f.call('/manager/jobs');assert.equal(await f.bucket.get(pending),null);
 assert.equal((await (await f.bucket.get(history)).json()).state,'completed');
});
