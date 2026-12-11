import test from 'node:test';import assert from 'node:assert/strict';
import {retainedImageRequest} from '../src/images/retained-route.js';
import proxy from '../k4-image-proxy.js';
const enabled={IMAGE_NATIVE_FALLBACK_ENABLED:'true',IMAGE_R2_ENABLED:'true',IMAGE_R2_X2_ENABLED:'true',ANALYTICS_ENABLED:'false'};
test('only the approved enabled prefix normalizes, preserving request identity and size/query',()=>{
 const original=new Request('https://www.k4studios.com/img-worker/i-test/xl.jpg?__k4delivery=r2-20261129',{method:'HEAD',headers:{Cookie:'k4_vid=test; k4_sid=one',Referer:'https://www.k4studios.com/Galleries/Test/i-test','CF-Connecting-IP':'192.0.2.8','Sec-Fetch-Site':'same-origin'}});
 const normalized=retainedImageRequest(original,enabled);assert.equal(normalized.url,original.url.replace('/img-worker/','/img/'));assert.equal(normalized.method,'HEAD');assert.deepEqual([...normalized.headers],[...original.headers]);
 const expedition=new Request('https://www.k4studios.com/Other/Expeditions/Test');assert.equal(retainedImageRequest(expedition,enabled),expedition);
 assert.equal(retainedImageRequest(original,{}).status,404);
 assert.equal(retainedImageRequest(new Request(original.url,{method:'POST'}),enabled).status,405);
 assert.equal(retainedImageRequest(new Request('https://www.k4studios.com/img-worker/Other/Expeditions/Test'),enabled).status,400);
});
test('retained route returns actual cached JPEG bytes and keeps HEAD and cache policy',async()=>{
 const previous=globalThis.caches;const pending=[];
 globalThis.caches={default:{async match(){return new Response(new Uint8Array([255,216,255,217]),{headers:{'Content-Type':'image/jpeg','Cache-Control':'public, max-age=31536000, immutable'}});},async put(){}}};
 try{
  const context={waitUntil:p=>pending.push(p)},env={...enabled,IMAGE_REGISTRY:{get:async()=>null}};
  for(const method of ['GET','HEAD']){
   const url='https://www.k4studios.com/img-worker/i-test/m.jpg?__k4delivery=r2-20261129';
   const response=await proxy.fetch(new Request(url,{method}),env,context);assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/jpeg');assert.equal(response.headers.get('Cache-Control'),'public, max-age=0, must-revalidate');
   assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],method==='GET'?[255,216,255,217]:[]);
  }
  await Promise.all(pending);
 }finally{globalThis.caches=previous;}
});
test('L, XL, src and X2 scraper protection runs before cached bytes or registry reads',async()=>{
 const previous=globalThis.caches;let imageReads=0;
 globalThis.caches={default:{async match(request){const u=new URL(request.url);if(u.hostname==='k4ratelimit.local')return new Response(u.pathname.endsWith('/count')?'40':'1');imageReads++;return new Response('must-not-serve');},async put(){}}};
 try{
  const env={...enabled,IMAGE_REGISTRY:{async get(){throw Error('Must block before registry');}}};
  for(const size of ['l','xl','src','x2']){
   for(const prefix of ['img','img-worker']){
    const response=await proxy.fetch(new Request(`https://www.k4studios.com/${prefix}/i-protected/${size}.jpg`,{headers:{'User-Agent':'unidentified-fetcher'}}),env,{waitUntil(){}});
    assert.equal(response.status,429,`${prefix}/${size}`);assert.equal(response.headers.get('Retry-After'),'60');assert.equal(response.headers.get('X-K4-Block-Reason'),'harvester-friction');
   }
  }
  assert.equal(imageReads,0);
 }finally{globalThis.caches=previous;}
});
