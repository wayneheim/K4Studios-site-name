import test from 'node:test';import assert from 'node:assert/strict';import sharp from 'sharp';
import {nativePurgePrefixes,publishNativeImage} from '../src/images/native-publisher.js';
import {sha256} from '../src/images/cloud/generation.js';
const bytes=await sharp({create:{width:40,height:30,channels:3,background:'#554433'}}).webp().toBuffer();
async function fixture(){
 const checksum='a'.repeat(32),assets=Object.fromEntries(['s','m','l'].map(size=>[size,{key:`webp/i-test/${checksum}/webp-s60-m50-l75-v2/${size}/test.webp`,bytes:bytes.length,width:40,height:30,sha256:null,watermarked:false}]));
 for(const a of Object.values(assets))a.sha256=await sha256(bytes);
 const records=new Map(),display=new Map();
 const source={async get(key){if(key.startsWith('webp/'))return {arrayBuffer:async()=>bytes};const value=records.get(key);return value?{json:async()=>JSON.parse(value)}:null;},async put(key,value){records.set(key,value);}};
 const destination={head:async key=>display.get(key),async put(key,value,metadata){display.set(key,{...metadata,size:value.byteLength,bytes:value});},async get(key){const o=display.get(key);return o?{arrayBuffer:async()=>o.bytes}:null;}};
 return {records,display,env:{IMAGE_REGISTRY:source,IMAGE_PUBLIC_DISPLAY:destination,IMAGE_PUBLIC_PURGE_TOKEN:'test-only'},pointer:{imageId:'i-test',source:{checksum,serial:1},active:{checksum,serial:1,assets}}};
}
test('targeted purge is limited to the artwork directory on known hosts',()=>{
 assert.deepEqual(nativePurgePrefixes('i-test'),['www.k4studios.com/img/i-test/','k4studios.com/img/i-test/','image-origin.k4studios.com/img/i-test/']);
 assert.throws(()=>nativePurgePrefixes('../'),/Invalid/);
});
test('failed purge remains pending and a no-copy retry completes that same targeted purge',async()=>{
 const f=await fixture();let requests=0;
 const fetcher=async(_url,options)=>{requests++;assert.deepEqual(JSON.parse(options.body),{prefixes:nativePurgePrefixes('i-test')});return requests===1?new Response('',{status:429}):Response.json({success:true});};
 const storage=async()=>{};
 await assert.rejects(publishNativeImage(f.env,f.pointer,{fetcher,storage}),/purge failed/);assert.equal(f.display.size,3);assert.equal(JSON.parse(f.records.get('manager/native/purge/i-test.json')).state,'pending');
 const next=await publishNativeImage(f.env,f.pointer,{fetcher,storage});assert.equal(next.changed.length,0);assert.equal(requests,2);assert.equal(JSON.parse(f.records.get('manager/native/purge/i-test.json')).state,'complete');
 await publishNativeImage(f.env,f.pointer,{fetcher,storage});assert.equal(requests,2,'complete images do not repeatedly purge');
});
test('current deployments stay unchanged without the new bucket binding',async()=>{
 assert.equal((await publishNativeImage({},{})).enabled,false);
 const f=await fixture();delete f.env.IMAGE_PUBLIC_PURGE_TOKEN;await assert.rejects(publishNativeImage(f.env,f.pointer),/not configured/);assert.equal(f.display.size,0);
});
