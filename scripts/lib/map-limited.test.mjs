import test from 'node:test';import assert from 'node:assert/strict';
import {mapLimited} from './map-limited.mjs';
test('bounded operations preserve ordering and settle active work on failure',async()=>{
 let active=0,peak=0;const values=[1,2,3,4];
 const output=await mapLimited(values,2,async value=>{peak=Math.max(peak,++active);await new Promise(resolve=>setTimeout(resolve,5-value));active--;return value*2;});
 assert.deepEqual(output,[2,4,6,8]);assert.equal(peak,2);assert.equal(active,0);
 await assert.rejects(mapLimited(values,2,async value=>{active++;await new Promise(resolve=>setTimeout(resolve,value===1?1:10));active--;if(value===1)throw Error('failed');}),/failed/);
 assert.equal(active,0,'No request can outlive failure cleanup');
});
