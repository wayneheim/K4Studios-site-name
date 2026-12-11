import test from 'node:test';import assert from 'node:assert/strict';
import {preparedBrowserResponse} from '../src/images/browser-response.js';import proxy from '../k4-image-proxy.js';
const checksum='a'.repeat(32),etag='"'+'b'.repeat(64)+'"',id='i-browsertest';
const proof=(slot='l')=>({kind:'prepared-current-r2',slot,revision:checksum+'-r1',etag,contentType:slot==='l'?'image/webp':'image/jpeg',validatedAt:Date.now()});
const stored=()=>new Response('pixels',{headers:{ETag:etag,'X-K4-Revision':checksum+'-r1','Content-Type':'image/webp','Content-Length':'6',Age:'130259',Date:'Tue, 08 Dec 2026 00:00:00 GMT',Expires:'Tue, 08 Dec 2027 00:00:00 GMT','Cache-Control':'public, max-age=31536000, immutable','X-Robots-Tag':'noai, noimageai'}});
test('a trusted retained alias gets 24h without inheriting an old internal Age',async()=>{
 const response=preparedBrowserResponse(stored(),new Request('https://www.k4studios.com/img/i-browsertest/l.webp'),proof());
 assert.equal(response.headers.get('Cache-Control'),'public, max-age=86400, must-revalidate');assert.equal(response.headers.get('Age'),null);assert.equal(response.headers.get('Expires'),null);assert.equal(await response.text(),'pixels');
});
test('forged or mismatched context cannot grant fresh browser TTL',()=>{
 for(const change of [{kind:'client-header'},{etag:'"old"'},{revision:'pending'},{contentType:'image/jpeg'},{slot:'original'}])assert.throws(()=>preparedBrowserResponse(stored(),new Request('https://test.invalid'),{...proof(),...change}),/trusted current/);
});
test('full Worker GET, HEAD and validators retain 24h for L, XL, src and X2 after protections',async()=>{
 const previous=globalThis.caches;const bytes=new TextEncoder().encode('pixels');const profile='webp-s60-m50-l75-v2';
 const assets=Object.fromEntries(['s','m','l','xl','x2'].map(slot=>[slot,{key:`${slot.length===1?'webp':'display'}/${id}/${checksum}/${profile}/${slot}/photo.${slot.length===1?'webp':'jpg'}`,sha256:'b'.repeat(64)}]));
 const pointer={imageId:id,galleries:['Galleries/Test'],source:{checksum,serial:1},active:{checksum,serial:1,profile,assets}};
 let registryReads=0;const bucket={async get(key){if(key.startsWith('registry/')){registryReads++;return {json:async()=>pointer};}return {body:bytes};}};
 globalThis.caches={default:{async match(request){if(!request.url.startsWith('https://k4-r2-cache.invalid/'))return null;const type=request.url.includes('/xl/')||request.url.includes('/x2/')?'image/jpeg':'image/webp';return new Response(bytes,{headers:{ETag:etag,'Content-Type':type,Age:'130259','Cache-Control':'public, max-age=31536000, immutable','Content-Length':'6'}});},async put(){}}};
 try{
  const env={IMAGE_R2_ENABLED:'true',IMAGE_R2_X2_ENABLED:'true',IMAGE_BROWSER_CACHE_24H:'true',IMAGE_REGISTRY:bucket,ANALYTICS_ENABLED:'false'},context={waitUntil(){}};
  for(const slot of ['l','xl','src','x2'])for(const method of ['GET','HEAD']){
   const url=`https://www.k4studios.com/img/${id}/${slot}.${slot==='l'?'webp':'jpg'}`;
   const headers={'User-Agent':'Mozilla/5.0','Cookie':'k4_vid=test','Referer':'https://www.k4studios.com/Galleries/Test/'+id};
   const response=await proxy.fetch(new Request(url,{method,headers}),env,context);
   assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'public, max-age=86400, must-revalidate');assert.equal(response.headers.get('Age'),null);assert.equal(await response.text(),method==='GET'?'pixels':'');
   const conditional=await proxy.fetch(new Request(url,{method,headers:{...headers,'If-None-Match':'"other", W/'+etag}}),env,context);
   assert.equal(conditional.status,304);assert.equal(await conditional.text(),'');assert.equal(conditional.headers.get('Content-Length'),null);assert.equal(conditional.headers.get('Cache-Control'),'public, max-age=86400, must-revalidate');
  }
  assert.equal(registryReads,16,'retained Worker still validates its selected generation; native CDN/R2 does not execute this path');
  pointer.source.serial=2;const missing=await proxy.fetch(new Request(`https://www.k4studios.com/img/${id}/l.webp`),env,context);assert.equal(missing.status,404);assert.equal(missing.headers.get('Cache-Control'),'no-store');
 }finally{globalThis.caches=previous;}
});
