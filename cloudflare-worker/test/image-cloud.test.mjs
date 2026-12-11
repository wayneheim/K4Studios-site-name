import test,{mock} from 'node:test';import assert from 'node:assert/strict';import sharp from 'sharp';
import {reserveTransforms,reserveWake,lockPublisher,unlockPublisher,budgetStatus} from '../src/images/cloud/ledger.js';
import {oauthHeader} from '../src/images/cloud/smugmug.js';import {createOAuthHeader} from '../../scripts/authorize-smugmug-owner.mjs';
import {prepareCloudImage,sha256} from '../src/images/cloud/generation.js';import cloudWorker,{pump,consume} from '../src/images/cloud/worker.js';
import {currentImageReady} from '../src/images/acquisition.js';import {resolveR2Delivery} from '../src/images/r2-delivery.js';
class Bucket{
 constructor(){this.data=new Map();this.serial=0;this.corrupt=null;}
 async get(key){const record=this.data.get(key);if(!record)return null;const bytes=this.corrupt===key?new TextEncoder().encode('corrupt'):new Uint8Array(record.bytes);return {etag:record.etag,body:new Response(bytes).body,json:async()=>JSON.parse(new TextDecoder().decode(bytes)),arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};}
 async put(key,value,options={}){const existing=this.data.get(key);if(options.onlyIf?.etagDoesNotMatch==='*'&&existing||options.onlyIf?.etagMatches&&options.onlyIf.etagMatches!==existing?.etag)return null;const bytes=typeof value==='string'?new TextEncoder().encode(value):new Uint8Array(value);const record={bytes:bytes.slice(),etag:String(++this.serial)};this.data.set(key,record);return {etag:record.etag};}
 async delete(key){this.data.delete(key);}
 async list({prefix='',limit=1000,cursor}={}){const entries=[...this.data].filter(([key])=>key.startsWith(prefix)).sort(([a],[b])=>a.localeCompare(b));const offset=Number(cursor)||0;return {objects:entries.slice(offset,offset+limit).map(([key,v])=>({key,size:v.bytes.length})),truncated:offset+limit<entries.length,cursor:String(offset+limit)};}
 async json(key){return(await this.get(key))?.json();}
}
const policy={enabled:true,imagesPlan:'free',verifiedBy:'test fixture',verifiedCycle:'2026-11',baselineUsed:0,monthlyLimit:4500};
test('an interrupted native delivery retains the job with a bounded retry and preserves quota backoffs',async()=>{
 const bucket=new Bucket(),id='eeeeeeee-1111-1111-1111-111111111111',key='manager/pending/'+id+'.json';
 const notBefore=new Date(Date.now()+86400000).toISOString();await bucket.put(key,JSON.stringify({id,state:'queued',notBefore,wakeAfter:new Date(Date.now()+1200000).toISOString(),cursor:9}));
 const get=bucket.get.bind(bucket);bucket.get=async key=>{if(key==='manager/cloud/policy.json')throw Error('Temporary storage failure');return get(key);};
 let acknowledged=0;await cloudWorker.queue({messages:[{body:{id},ack(){acknowledged++;}}]},{IMAGE_REGISTRY:bucket});
 const job=await bucket.json(key);assert.equal(acknowledged,1);assert.equal(job.state,'queued');assert.equal(job.cursor,9);assert.equal(job.wakeAfter,null);assert.equal(job.notBefore,notBefore);
 assert.match(job.error,/automatic retry/);
});
test('unverified usage blocks all paid operations, and concurrent reservations cannot exceed the cap',async()=>{
 const bucket=new Bucket();assert.equal((await reserveTransforms(bucket,{...policy,imagesPlan:'paid'})).allowed,false);
 assert.equal((await reserveTransforms(bucket,{...policy,verifiedBy:null})).allowed,false);
 const result=await Promise.all(Array.from({length:30},()=>reserveTransforms(bucket,{...policy,monthlyLimit:6},Date.UTC(2026,10,30))));
 assert.equal(result.filter(r=>r.allowed).length,2);assert.equal((await bucket.json('manager/cloud/budget/2026-11.json')).used,6);
 assert.equal((await reserveTransforms(bucket,{...policy,monthlyLimit:6},Date.UTC(2026,11,1))).allowed,true,'new calendar month resumes independently');
 assert.equal((await bucket.json('manager/cloud/budget/2026-11.json')).used,6,'failed/abandoned attempts are never refunded');
});
test('provider baseline and exhausted-provider signal reduce displayed and usable headroom',async()=>{
 const bucket=new Bucket(),now=Date.UTC(2026,10,30),p={...policy,baselineUsed:4498};assert.equal((await reserveTransforms(bucket,p,now)).allowed,false);
 await bucket.put('manager/cloud/budget/2026-11.json',JSON.stringify({cycle:'2026-11',used:3,limit:4500,providerExhausted:true}));assert.equal((await budgetStatus(bucket,policy,now)).cloudflareRemaining,0);assert.equal((await reserveTransforms(bucket,policy,now)).allowed,false);
 await bucket.put('manager/cloud/budget/2026-11.json','{"cycle":"2026-11","used":null,"limit":4500}');await assert.rejects(reserveTransforms(bucket,policy,now),/Invalid budget record/);
});
test('daily native-queue dispatch cap and publisher leases survive independent invocations',async()=>{
 const bucket=new Bucket(),now=Date.UTC(2026,10,30);await bucket.put('manager/cloud/daily/2026-11-30.json','{"day":"2026-11-30","sent":999}');assert.equal(await reserveWake(bucket,now),true);assert.equal(await reserveWake(bucket,now),false);assert.equal(await reserveWake(bucket,now+86400000),true);
 assert.equal(await lockPublisher(bucket,'first',now),true);assert.equal(await lockPublisher(bucket,'second',now+1),false);await unlockPublisher(bucket,'second');assert.equal(await lockPublisher(bucket,'third',now+2),false);await unlockPublisher(bucket,'first');assert.equal(await lockPublisher(bucket,'second',now+3),true);
});
test('Worker OAuth matches the existing verified owner-signing implementation',async()=>{
 const env={SMUGMUG_API_KEY:'test-key',SMUGMUG_API_SECRET:'test-secret',SMUGMUG_ACCESS_TOKEN:'test-token',SMUGMUG_ACCESS_TOKEN_SECRET:'test-token-secret'};
 const url='https://api.smugmug.com/api/v2/image/fixture?_expand=ImageSizeDetails&_verbosity=3',options={nonce:'fixed-test',timestamp:'1796083200'};
 assert.equal(await oauthHeader(url,env,options),createOAuthHeader('GET',url,env.SMUGMUG_API_KEY,env.SMUGMUG_API_SECRET,{...options,token:env.SMUGMUG_ACCESS_TOKEN,tokenSecret:env.SMUGMUG_ACCESS_TOKEN_SECRET}));
});
async function fixture(){
 const bucket=new Bucket(),id='i-fixture',gallery='Galleries/Test',sizes={s:[40,30],m:[60,45],l:[80,60],xl:[100,75],x2:[120,90]},names={s:'ImageSizeSmall',m:'ImageSizeMedium',l:'ImageSizeLarge',xl:'ImageSizeXLarge',x2:'ImageSizeX2Large'};
 let serial=1,watermarked=false,stale=false,providerLimit=false;const calls=[],encoded=[],inputs=new Map();
 const url=slot=>`https://photos.smugmug.com/test/${id}/stable/${slot.toUpperCase()}/test.jpg`;
 const image=()=>({ImageKey:'fixture',ArchivedMD5:String(serial).repeat(32),Serial:serial,LastUpdated:'2026-11-30T00:00:00Z',Uri:'/api/v2/image/fixture-'+serial,Uris:{ImageSizeDetails:'/details'}});
 const api=async path=>{calls.push(path);const details=Object.fromEntries(Object.entries(sizes).map(([slot,[width,height]])=>[names[slot],{Url:url(slot),Width:width,Height:height,Watermarked:watermarked&&slot==='xl'}]));if(stale&&!path.includes('!size'))details.ImageSizeLarge.Height++;
 return {Response:{Image:image(),...details},Expansions:{'/details':{ImageSizeDetails:details}}};};
 const fetcher=async input=>{const target=new URL(input);assert.equal(target.hostname,'photos.smugmug.com');assert.ok(!target.pathname.includes('/O/'));const slot=target.pathname.match(/\/(S|M|L|XL|X2)\//)[1].toLowerCase();const key=serial+':'+slot;
  if(!inputs.has(key))inputs.set(key,await sharp({create:{width:sizes[slot][0],height:sizes[slot][1],channels:3,background:serial===1?'#a08866':'#665544'}}).jpeg().toBuffer());return new Response(inputs.get(key));};
 const images={async info(stream){const bytes=Buffer.from(await new Response(stream).arrayBuffer());return sharp(bytes).metadata();},input(stream){return {async output(options){if(providerLimit)throw Error('9422 transformation allowance');const bytes=await new Response(stream).arrayBuffer();encoded.push(options);const result=await sharp(Buffer.from(bytes)).webp({quality:options.quality}).toBuffer();return {response:()=>new Response(result,{headers:{'Content-Type':'image/webp'}})};}};}};
 const env={IMAGE_REGISTRY:bucket,IMAGES:images},item={id,galleries:[gallery],sizes:{s:'S',m:'M',l:'L',xl:'XL'}};
 const generation=(kind='acquire',p=policy)=>prepareCloudImage(env,item,kind,p,{api,fetcher,storage:async()=>{}});
 return {bucket,id,gallery,env,item,calls,encoded,inputs,generation,api,fetcher,setSerial:value=>{serial=value;},setWatermark:value=>{watermarked=value;},setStale:value=>{stale=value;},setProviderLimit:value=>{providerLimit=value;}};
}
test('cloud converts only S/M/L at 60/50/75, verifies all five objects, and preserves same-size JPEG sources',async()=>{
 const f=await fixture();f.setStale(true);assert.equal((await f.generation()).state,'ready');const pointer=await f.bucket.json('registry/'+f.id+'.json');assert.ok(currentImageReady(pointer));assert.deepEqual(f.encoded.map(o=>o.quality),[60,50,75]);assert.ok(f.calls.some(path=>path.endsWith('!sizelarge')));
 for(const slot of ['xl','x2'])assert.equal(pointer.active.assets[slot].sha256,await sha256(f.inputs.get('1:'+slot)));
 for(const slot of ['s','m','l','xl','x2']){
  const asset=pointer.active.assets[slot],name=['s','m','l'].includes(slot)?'test.webp':'test.jpg';
  assert.equal(asset.filename,name);assert.ok(asset.key.endsWith('/'+slot+'/'+name));
 }
 assert.ok(![...f.bucket.data.keys()].some(key=>/^display\/.+\/(s|m|l)\.jpg$/.test(key)));assert.equal(pointer.source.urls.l,'https://photos.smugmug.com/test/i-fixture/stable/L/test.jpg');
 const calls=f.encoded.length;assert.equal((await f.generation()).changed,false);assert.equal(f.encoded.length,calls,'ready assets do not transform on views');
});
test('confirmed nominal size rounding preserves decoded dimensions and records API dimensions',async()=>{
 const f=await fixture();
 const api=async path=>{const value=await f.api(path);for(const details of [value.Response,value.Expansions?.['/details']?.ImageSizeDetails])if(details?.ImageSizeLarge)details.ImageSizeLarge.Height=61;return value;};
 const result=await prepareCloudImage(f.env,f.item,'acquire',policy,{api,fetcher:f.fetcher,storage:async()=>{}});
 assert.equal(result.state,'ready');const pointer=await f.bucket.json('registry/'+f.id+'.json'),large=pointer.active.assets.l;
 assert.equal(large.width,80);assert.equal(large.height,60);assert.deepEqual(large.apiNominalDimensions,{width:80,height:61});
 assert.ok(f.calls.some(path=>path.endsWith('!sizelarge')));assert.equal(f.encoded.length,3);assert.equal(currentImageReady(pointer),true);
});
test('new watermark holds use no quota; failed byte verification never promotes a generation',async()=>{
 const f=await fixture();f.setWatermark(true);await assert.rejects(f.generation(),/watermarked/);assert.equal(f.encoded.length,0);assert.equal(await f.bucket.json('manager/cloud/budget/'+new Date().toISOString().slice(0,7)+'.json'),undefined);
 f.setWatermark(false);f.bucket.corrupt=`webp/${f.id}/${'1'.repeat(32)}/webp-s60-m50-l75-v2/l/test.webp`;await assert.rejects(f.generation(),/R2 verification failed/);assert.equal(await f.bucket.json('registry/'+f.id+'.json'),undefined);
});
test('a deferred replacement retains the last verified source and generation together',async()=>{
 const f=await fixture();await f.generation();const pointer=await f.bucket.json('registry/'+f.id+'.json'),oldHash=pointer.active.assets.l.sha256;
 f.setSerial(2);const cycle=new Date().toISOString().slice(0,7);await f.bucket.put('manager/cloud/budget/'+cycle+'.json',JSON.stringify({cycle,limit:4500,used:4500}));
 const result=await f.generation('scan');assert.equal(result.state,'deferred');const pending=await f.bucket.json('registry/'+f.id+'.json');assert.equal(pending.source.serial,1);assert.equal(pending.active.serial,1);
 const served=await resolveR2Delivery(new Request('https://test.invalid/img/i-fixture/l.webp'),{canonicalImageId:f.id,size:'l',format:'webp'},{IMAGE_R2_ENABLED:'true',IMAGE_REGISTRY:f.bucket},{},null);assert.equal(served.response.status,200);await served.response.body.cancel();assert.equal(f.encoded.length,3);
 await f.bucket.put('manager/cloud/budget/'+cycle+'.json',JSON.stringify({cycle,limit:4500,used:0}));assert.equal((await f.generation('scan')).state,'ready');assert.notEqual((await f.bucket.json('registry/'+f.id+'.json')).active.assets.l.sha256,oldHash);
});
test('ready metadata cannot hide a physically missing derivative; repair converts only that slot',async()=>{
 const f=await fixture();await f.generation();const key='registry/'+f.id+'.json',previous=await f.bucket.json(key),before=f.encoded.length;
 await f.bucket.delete(previous.active.assets.m.key);
 assert.equal(currentImageReady(await f.bucket.json(key)),true,'metadata alone still looks ready');
 const downloads=[];const result=await prepareCloudImage(f.env,f.item,'acquire',policy,{api:f.api,fetcher:async url=>{downloads.push(url);return f.fetcher(url);},storage:async()=>{}});
 assert.equal(result.changed,true);assert.equal(f.encoded.length,before+1);assert.equal(downloads.length,1);assert.match(String(downloads[0]),/\/M\//);
 const repaired=await f.bucket.json(key);for(const slot of ['s','l','xl','x2'])assert.deepEqual(repaired.active.assets[slot],previous.active.assets[slot]);
 assert.ok(await f.bucket.get(repaired.active.assets.m.key));
 const calls=f.calls.length;await f.generation();assert.equal(f.calls.length,calls,'a complete inventory needs no SmugMug metadata or bytes');
});

test('a failed native promotion resumes the verified replacement instead of reverting or converting again',async()=>{
 const f=await fixture();await f.generation();f.setSerial(2);
 const options={api:f.api,fetcher:f.fetcher,storage:async()=>{},publish:async()=>{throw Error('Native targeted purge failed; repair remains pending');}};
 await assert.rejects(prepareCloudImage(f.env,f.item,'scan',policy,options),/purge failed/);
 assert.equal((await f.bucket.json('registry/'+f.id+'.json')).source.serial,1);
 assert.equal(f.encoded.length,6);
 let promoted;
 const result=await prepareCloudImage(f.env,f.item,'acquire',policy,{...options,publish:async(_env,pointer)=>{promoted=pointer.source.serial;}});
 assert.equal(result.changed,true);assert.equal(result.conversions,0);assert.equal(promoted,2);
 assert.equal((await f.bucket.json('registry/'+f.id+'.json')).source.serial,2);
 assert.equal(f.encoded.length,6,'retry reuses prepared bytes');
 assert.equal((await f.bucket.json('manager/native/prepared/'+f.id+'.json')).state,'complete');
});
test('missing protected JPEG repair uses zero WebP transformations',async()=>{
 const f=await fixture();await f.generation();const pointer=await f.bucket.json('registry/'+f.id+'.json');await f.bucket.delete(pointer.active.assets.xl.key);
 await f.generation();assert.equal(f.encoded.length,3);assert.ok(await f.bucket.get(pointer.active.assets.xl.key));
});
test('Expedition preparation is rejected before storage, owner API or conversion work',async()=>{
 const f=await fixture();f.item.galleries=['Other/Expeditions/Test'];await assert.rejects(f.generation(),/Expedition images must remain on SmugMug/);assert.equal(f.bucket.data.size,0);assert.equal(f.calls.length,0);assert.equal(f.encoded.length,0);
});
test('disabled processor does not fetch owner metadata, consume jobs, or enqueue work',async()=>{
 const bucket=new Bucket(),env={IMAGE_REGISTRY:bucket,IMAGE_WORK:{send(){throw Error('Must not enqueue');}}};const job={id:'aaaaaaaa-1111-1111-1111-111111111111',kind:'acquire',imageId:'i-fixture',state:'queued',freeOnly:true};await bucket.put('manager/pending/'+job.id+'.json',JSON.stringify(job));
 assert.equal((await pump(env)).enabled,false);await consume(env,job.id);assert.deepEqual(await bucket.json('manager/pending/'+job.id+'.json'),job);
});
test('localhost manual publishing holds the same lease and consumes no additional cloud transforms',async()=>{
 const f=await fixture();await f.generation();const id='cccccccc-1111-1111-1111-111111111111',owner='local:dddddddd-1111-1111-1111-111111111111',env={...f.env,IMAGE_CLOUD_TOKEN:'test-control',IMAGE_WORK:{async send(){throw Error('Local publisher must pause cloud wakeups');}}};
 await f.bucket.put('manager/cloud/policy.json',JSON.stringify(policy));await f.bucket.put('manager/cloud/catalog.json',JSON.stringify({version:1,galleries:[f.gallery],images:{[f.id]:[0]},sizes:{[f.id]:f.item.sizes},fetchedAt:new Date().toISOString()}));await f.bucket.put('manager/cloud/state.json',JSON.stringify({readyIds:[],failed:{}}));await f.bucket.put('manager/pending/'+id+'.json',JSON.stringify({id,kind:'acquire',imageId:f.id,gallery:f.gallery,freeOnly:true,state:'queued'}));
 const call=(action,extra={})=>cloudWorker.fetch(new Request('https://test.invalid/publisher/'+action,{method:'POST',headers:{Authorization:'Bearer test-control','Content-Type':'application/json'},body:JSON.stringify({owner,...extra})}),env);
 assert.equal((await call('acquire')).status,200);assert.equal((await pump(env)).localPublisher,true);await consume(env,id);assert.equal((await f.bucket.json('manager/pending/'+id+'.json')).state,'queued');assert.equal((await call('renew')).status,200);assert.equal((await call('sync',{ids:[f.id]})).status,200);assert.equal((await f.bucket.json('manager/status.json')).progress.ready,1);assert.equal(f.encoded.length,3);assert.equal((await call('release')).status,200);
});
test('a completed source image updates cloud inventory and durable job history without another transform',async()=>{
 const f=await fixture();await f.generation();const id='aaaaaaaa-1111-1111-1111-111111111111';
 await f.bucket.put('manager/cloud/policy.json',JSON.stringify(policy));await f.bucket.put('manager/cloud/catalog.json',JSON.stringify({version:1,galleries:[f.gallery],images:{[f.id]:[0]},sizes:{[f.id]:f.item.sizes},fetchedAt:new Date().toISOString()}));await f.bucket.put('manager/cloud/state.json',JSON.stringify({readyIds:[],failed:{[f.id]:'old hold'}}));
 await f.bucket.put('manager/pending/'+id+'.json',JSON.stringify({id,kind:'acquire',imageId:f.id,gallery:f.gallery,freeOnly:true,state:'queued',error:'Previous delivery interrupted'}));
 await consume({...f.env,IMAGE_WORK:{send(){throw Error('Only one image');}}},id);
 assert.equal(await f.bucket.json('manager/pending/'+id+'.json'),undefined);assert.equal((await f.bucket.json('manager/jobs/'+id+'.json')).state,'completed');assert.equal((await f.bucket.json('manager/jobs/'+id+'.json')).error,null);assert.equal((await f.bucket.json('manager/status.json')).progress.ready,1);assert.equal(f.encoded.length,3);
});
test('catalog refresh uses Workers-compatible manual redirects and replaces a stale inventory',async()=>{
 const f=await fixture(),originalFetch=globalThis.fetch;
 const catalog={version:1,galleries:[f.gallery],images:{[f.id]:[0]},sizes:{[f.id]:f.item.sizes}};
 await f.bucket.put('manager/cloud/policy.json',JSON.stringify(policy));await f.bucket.put('manager/cloud/state.json',JSON.stringify({readyIds:[],failed:{}}));
 await f.bucket.put('manager/cloud/catalog.json',JSON.stringify({...catalog,images:{},fetchedAt:'2026-11-30T00:00:00Z'}));
 let calls=0;globalThis.fetch=async(url,options)=>{calls++;assert.equal(options.redirect,'manual');assert.equal(new URL(url).searchParams.get('catalog'),'live-leaf-v2');return Response.json(catalog);};
 try{
  await pump({...f.env,CATALOG_URL:'https://www.k4studios.com/image-delivery-catalog.json'});
  const cached=await f.bucket.json('manager/cloud/catalog.json');assert.equal(cached.loaderRevision,'live-leaf-v2');assert.ok(cached.images[f.id]);assert.equal(calls,1);
  assert.ok((await f.bucket.json('manager/eligible.json')).images[f.id]);
 }finally{globalThis.fetch=originalFetch;}
});
test('monthly-limit work survives in R2 and the scheduler resumes it after reset with native queue wakeup',async()=>{
 const f=await fixture(),id='bbbbbbbb-1111-1111-1111-111111111111',clock=Date.UTC(2026,10,30,20);
 const originalFetch=globalThis.fetch;mock.timers.enable({apis:['Date'],now:clock});
 const wakes=[],env={...f.env,AUDIO_ARCHIVE:new Bucket(),IMAGE_PILOT:new Bucket(),CATALOG_URL:'https://image-r2-test-20261130--k4studios.netlify.app/image-delivery-catalog.json',IMAGE_WORK:{async send(message){wakes.push(message);}},SMUGMUG_API_KEY:'test-key',SMUGMUG_API_SECRET:'test-secret',SMUGMUG_ACCESS_TOKEN:'test-token',SMUGMUG_ACCESS_TOKEN_SECRET:'test-token-secret'};
 globalThis.fetch=async input=>{const url=new URL(input);if(url.hostname==='api.smugmug.com')return Response.json({Code:200,...await f.api(url.pathname)});if(url.hostname==='photos.smugmug.com')return f.fetcher(input);return new Response('unavailable',{status:404});};
 try{
  await f.bucket.put('manager/cloud/policy.json',JSON.stringify({...policy,monthlyLimit:3}));await f.bucket.put('manager/cloud/budget/2026-11.json',JSON.stringify({cycle:'2026-11',used:3,limit:3}));
  await f.bucket.put('manager/cloud/catalog.json',JSON.stringify({version:1,galleries:[f.gallery],images:{[f.id]:[0]},sizes:{[f.id]:f.item.sizes},fetchedAt:new Date().toISOString()}));await f.bucket.put('manager/cloud/state.json',JSON.stringify({readyIds:[],failed:{}}));
  await f.bucket.put('manager/pending/'+id+'.json',JSON.stringify({id,kind:'acquire',imageId:f.id,gallery:f.gallery,freeOnly:true,state:'queued'}));
  await consume(env,id);const deferred=await f.bucket.json('manager/pending/'+id+'.json');assert.equal(deferred.state,'queued');assert.equal(deferred.notBefore,'2026-12-01T00:00:00.000Z');assert.equal(f.encoded.length,0);
  mock.timers.setTime(Date.UTC(2026,11,1));assert.equal((await pump(env)).sent,1);assert.equal(wakes[0].id,id);await consume(env,id);
  assert.equal((await f.bucket.json('manager/jobs/'+id+'.json')).state,'completed');assert.equal(await f.bucket.json('manager/pending/'+id+'.json'),undefined);assert.equal(f.encoded.length,3);assert.equal((await f.bucket.json('manager/cloud/budget/2026-12.json')).used,3);assert.equal((await f.bucket.json('manager/cloud/budget/2026-11.json')).used,3);
 }finally{globalThis.fetch=originalFetch;mock.timers.reset();}
});
