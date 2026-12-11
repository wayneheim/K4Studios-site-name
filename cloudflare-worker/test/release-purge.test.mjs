import test from 'node:test';import assert from 'node:assert/strict';
import {purgeReleaseData} from '../src/images/release-purge.js';
test('private publisher purges only approved release files, preserving versioned query variants',async()=>{
 const files=['https://www.k4studios.com/image-manifest.json?v=current','https://www.k4studios.com/'];let calls=0;
 const fetcher=async(_url,options)=>{calls++;assert.deepEqual(JSON.parse(options.body),{files});return Response.json({success:true});};
 assert.deepEqual(await purgeReleaseData({IMAGE_PUBLIC_PURGE_TOKEN:'fixture'},files,fetcher),{purged:2});assert.equal(calls,1);
 await assert.rejects(purgeReleaseData({IMAGE_PUBLIC_PURGE_TOKEN:'fixture'},['https://other.test/image-manifest.json'],fetcher),/outside/);
 await assert.rejects(purgeReleaseData({IMAGE_PUBLIC_PURGE_TOKEN:'fixture'},['https://www.k4studios.com/admin'],fetcher),/outside/);assert.equal(calls,1);
});
