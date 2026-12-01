import test from 'node:test';
import assert from 'node:assert/strict';
import {imageStorageGuard} from './lib/image-storage-guard.mjs';
test('storage guard counts all account Standard payload/metadata and refuses excess or unverified usage',()=>{
  assert.throws(()=>imageStorageGuard({}),/could not be verified/);
  const guard = imageStorageGuard({standard:{uploaded:{payloadSize:10,metadataSize:5},published:{payloadSize:70,metadataSize:5}}},100);
  guard.reserve(10); assert.equal(guard.reservedBytes,100);
  assert.throws(()=>guard.reserve(1),/guard reached/); assert.equal(guard.reservedBytes,100);
  assert.throws(()=>guard.reserve(-5),/guard reached/);
});
