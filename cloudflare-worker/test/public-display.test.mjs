import test from 'node:test';import assert from 'node:assert/strict';import sharp from 'sharp';
import {publishPublicDisplay,publicDisplayKey,publicDisplayReady} from '../src/images/public-display.js';
import {sha256} from '../src/images/cloud/generation.js';
const bytes=await sharp({create:{width:400,height:300,channels:3,background:'#806d58'}}).webp().toBuffer();
const fixture=async()=>{
 const checksum='a'.repeat(32),assets=Object.fromEntries(['s','m','l'].map(size=>[size,{key:`webp/i-test/${checksum}/webp-s60-m50-l75-v2/${size}/test.webp`,sha256:null,bytes:bytes.length,width:400,height:300,watermarked:false}]));
 for(const a of Object.values(assets))a.sha256=await sha256(bytes);
 const data=new Map(),purges=[],pointer={imageId:'i-test',source:{checksum,serial:1},active:{checksum,serial:1,assets}};
 const source={get:async()=>({arrayBuffer:async()=>bytes})};
 const destination={head:async key=>data.get(key),put:async(key,body,options)=>data.set(key,{...options,size:body.byteLength,bytes:body}),get:async key=>{const value=data.get(key);return value?{arrayBuffer:async()=>value.bytes}:null;}};
 return {pointer,data,purges,options:{source,destination,purge:async changed=>purges.push(changed)}};
};
test('publishes only S/M/L with original bytes, public TTL, revision metadata and targeted purge',async()=>{
 const f=await fixture();const result=await publishPublicDisplay(f.pointer,f.options);assert.equal(result.changed.length,3);assert.equal(f.data.size,3);assert.equal(f.purges.length,1);
 assert.deepEqual([...f.data.keys()],['img/i-test/s.webp','img/i-test/m.webp','img/i-test/l.webp']);
 assert.equal(f.data.get('img/i-test/s.webp').httpMetadata.cacheControl,'public, max-age=86400, must-revalidate');
 const second=await publishPublicDisplay(f.pointer,f.options);assert.equal(second.changed.length,0);assert.equal(f.purges.length,1);
});
test('missing source and unverified watermark prevent all public writes',async()=>{
 const f=await fixture();f.pointer.active.assets.m.watermarked=true;await assert.rejects(publishPublicDisplay(f.pointer,f.options),/policy/);assert.equal(f.data.size,0);
 f.pointer.active.assets.m.watermarked=false;f.options.source.get=async()=>null;await assert.rejects(publishPublicDisplay(f.pointer,f.options),/Missing source/);assert.equal(f.data.size,0);
});
test('protected sizes have no public storage alias',()=>{for(const size of ['xl','src','x2'])assert.throws(()=>publicDisplayKey('i-test',size),/Protected/);});
test('Expedition membership cannot be projected into the public bucket',async()=>{
 const f=await fixture();f.pointer.galleries=['Other/Expeditions/Test'];await assert.rejects(publishPublicDisplay(f.pointer,f.options),/Expedition/);assert.equal(f.data.size,0);
});
test('public readiness detects a missing alias despite complete private readiness metadata',async()=>{
 const f=await fixture();await publishPublicDisplay(f.pointer,f.options);
 assert.equal(await publicDisplayReady(f.pointer,f.options.destination),true);
 f.data.delete('img/i-test/m.webp');assert.equal(await publicDisplayReady(f.pointer,f.options.destination),false);
});
