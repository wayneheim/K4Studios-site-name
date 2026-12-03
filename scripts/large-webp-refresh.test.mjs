// Real batch implementation against an isolated SQLite/R2/API fixture. No network.
// Requires node --experimental-test-module-mocks --test <this file>.
import test,{mock} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {pathToFileURL} from 'node:url';import sharp from 'sharp';
import {resolveR2Delivery} from '../cloudflare-worker/src/images/r2-delivery.js';
test('L75 generation survives republish and failed verification without serving a stale cached WebP',async()=>{
 const fixture=path.resolve('tmp/image-migration/refresh-fixture-'+crypto.randomUUID());fs.mkdirSync(fixture,{recursive:true});
 const slots=['s','m','l','xl','x2'],id='i-fixture',gallery='Galleries/Fixture',profile='webp-s60-m50-l75-v2';
 let serial=1,corrupt=false,pendingRejected=0,staleLarge=true,metadataCalls=0;const objects=new Map(),fetches=[],images=new Map();
 const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
 const checksum=()=>String(serial).repeat(32);
 const sizes={s:[40,30],m:[60,45],l:[80,60],xl:[100,75],x2:[120,90]};
 const sourceUrl=slot=>`https://photos.smugmug.com/fixture/${id}/stable/hash/${slot.toUpperCase()}/image.jpg`;
 const api=async()=>{
  metadataCalls++;
  const details=Object.fromEntries(slots.map(slot=>[({s:'ImageSizeSmall',m:'ImageSizeMedium',l:'ImageSizeLarge',xl:'ImageSizeXLarge',x2:'ImageSizeX2Large'})[slot],{Url:sourceUrl(slot),Width:sizes[slot][0],Height:sizes[slot][1],Watermarked:false}]));
  if(staleLarge){details.ImageSizeLarge.Height++;staleLarge=false;}
  if(serial===1)details.ImageSizeXLarge={...details.ImageSizeLarge,Url:sourceUrl('l'),Width:80,Height:metadataCalls<3?61:60};
  return {body:{Response:{Image:{ArchivedMD5:checksum(),Serial:serial,LastUpdated:`2026-11-30T00:0${serial}:00Z`,Uri:'/api/v2/image/fixture',Uris:{ImageSizeDetails:'/details'}},...details},Expansions:{'/details':{ImageSizeDetails:details}}}};
 };
 const bucket={async get(key){const bytes=objects.get(key);return bytes?{json:async()=>JSON.parse(bytes.toString()),body:new Uint8Array(bytes)}:null;}};
 const cacheMap=new Map(),cache={async match(req){return cacheMap.get(req.url)?.clone();},async put(req,res){cacheMap.set(req.url,res.clone());}};
 const resolve=()=>resolveR2Delivery(new Request('https://test.invalid/img/'+id+'/l.webp'),{canonicalImageId:id,size:'l',format:'webp'},{IMAGE_R2_ENABLED:'true',IMAGE_REGISTRY:bucket},{},cache);
 const store={
  async get(key){if(corrupt&&key===`webp/${id}/${checksum()}/${profile}/l/image.webp`)return Buffer.from('invalid-transfer');return objects.get(key)||null;},
  async put(key,bytes){
   objects.set(key,Buffer.from(bytes));
   if(key.startsWith('registry/')){
    const pointer=JSON.parse(bytes.toString());
    if(pointer.source.serial!==pointer.active.serial){assert.equal((await resolve()).response.status,404);pendingRejected++;}
    else for(const asset of Object.values(pointer.active.assets)){assert.ok(objects.has(asset.key));assert.equal(hash(objects.get(asset.key)),asset.sha256);}
   }
  },
 };
 const metrics={standard:{uploaded:{payloadSize:0,metadataSize:0},published:{payloadSize:0,metadataSize:0}}};
 mock.module(new URL('./inspect-smugmug-owner.mjs',import.meta.url),{namedExports:{api}});
 mock.module(new URL('./lib/image-cloudflare-client.mjs',import.meta.url),{namedExports:{createImageCloudflareClient:()=>({objects:()=>store,json:async()=>({result:metrics})})}});
 const sources=Object.fromEntries(slots.map(slot=>[slot,sourceUrl(slot)]));
 const plan={scope:'fixture',imageCount:1,galleries:[{id:gallery}],images:[{id,galleries:[gallery],sources}]};
 mock.module(new URL('./lib/named-image-plan.mjs',import.meta.url),{namedExports:{namedImagePlan:async()=>plan}});
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async input=>{
  const url=new URL(input);assert.equal(url.hostname,'photos.smugmug.com');assert.ok(!url.pathname.includes('/O/'));fetches.push(url.href);
  const match=url.pathname.match(/\/stable\/hash\/(S|M|L|XL|X2)\//);assert.ok(match);const slot=match[1].toLowerCase(),version=serial;
  const key=version+':'+slot;if(!images.has(key))images.set(key,await sharp({create:{width:sizes[slot][0],height:sizes[slot][1],channels:3,background:version===1?'#785634':version===2?'#a08866':'#556677'}}).jpeg().toBuffer());
  return new Response(images.get(key),{headers:{'Content-Type':'image/jpeg'}});
 };
 try{
  // Only relocate filesystem output and resolve imports; execute the actual
  // production module's logic, not a second implementation of the pipeline.
  const sourceFile=path.resolve('scripts/wild-west-image-batch.mjs');
  let source=fs.readFileSync(sourceFile,'utf8').replace('const root = fileURLToPath(new URL("../", import.meta.url));','const root = '+JSON.stringify(fixture)+';');
  source=source.replace(/from (["'])(\.{1,2}\/[^"']+)\1/g,(_,quote,spec)=>'from '+JSON.stringify(new URL(spec,pathToFileURL(sourceFile)).href));
  const executable=path.join(fixture,'batch-under-test.mjs');fs.writeFileSync(executable,source);
  const {runGalleryImageJob}=await import(pathToFileURL(executable));
  let result=await runGalleryImageJob(gallery,'batch');assert.equal(result.failed,0);
  let pointer=JSON.parse(objects.get('registry/'+id+'.json'));
  assert.equal(pointer.active.assets.l.quality,75);assert.equal(pointer.active.assets.l.height,60,'fresh API confirmation recovers stale size metadata without resizing');assert.equal(pointer.active.assets.s.quality,60);assert.equal(pointer.active.assets.m.quality,50);
  for(const slot of ['xl','x2'])assert.equal(pointer.active.assets[slot].sha256,hash(images.get(slot==='xl'?'1:l':'1:x2')));
  assert.equal(pointer.active.assets.xl.height,60,'shared capped-size URL must also refresh mismatched metadata');
  const old=await resolve();assert.equal(old.response.headers.get('Content-Type'),'image/webp');await old.response.arrayBuffer();
  const oldHash=pointer.active.assets.l.sha256;serial=2;
  result=await runGalleryImageJob(gallery,'scan');assert.equal(result.changed,1);assert.equal(result.failed,0);
  pointer=JSON.parse(objects.get('registry/'+id+'.json'));assert.equal(pointer.active.serial,2);assert.notEqual(pointer.active.assets.l.sha256,oldHash);
  assert.equal((await resolve()).response.status,200);
  serial=3;corrupt=true;result=await runGalleryImageJob(gallery,'scan');assert.equal(result.failed,1);
  pointer=JSON.parse(objects.get('registry/'+id+'.json'));assert.equal(pointer.source.serial,3);assert.equal(pointer.active.serial,2);
  assert.equal((await resolve()).response.status,404,'cached prior revision must stay blocked after transfer failure');
  corrupt=false;result=await runGalleryImageJob(gallery,'acquire',id);assert.equal(result.failed,0);
  pointer=JSON.parse(objects.get('registry/'+id+'.json'));assert.equal(pointer.active.serial,3);assert.equal(pointer.active.assets.l.quality,75);
  assert.equal((await resolve()).response.status,200);assert.equal(pendingRejected,2);
  assert.ok(![...objects.keys()].some(key=>key.endsWith('/l.jpg')),'new generations upload L WebP only');
  assert.equal(new Set(fetches).size,5,'all replacements use exactly the same five source URLs');
  fs.writeFileSync('docs/large-webp-refresh-fixture-2026-11-30.json',JSON.stringify({checkedAt:new Date().toISOString(),passed:true,generations:3,sourceUrlsUnchanged:true,failedTransferRecovered:true,oldCachedRevisionBlocked:true,largeJPEGsRetainedInR2:false,xlX2RemainJpeg:true,networkRequests:0},null,2)+'\n');
 }finally{globalThis.fetch=originalFetch;mock.restoreAll();}
});
