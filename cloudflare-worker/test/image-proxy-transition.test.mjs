import test from 'node:test';
import assert from 'node:assert/strict';
import proxy from '../k4-image-proxy.js';
test('a cached first JPEG is revalidating in the migration namespace before any registry exists',async()=>{
 const previous=globalThis.caches;
 globalThis.caches={default:{async match(){return new Response('cached-jpeg',{headers:{'Content-Type':'image/jpeg','Cache-Control':'public, max-age=31536000, immutable'}})},async put(){}}};
 const env={IMAGE_R2_ENABLED:'true',IMAGE_REGISTRY:{async get(){return null;}},ANALYTICS_ENABLED:'false'};
 try {
  const response=await proxy.fetch(new Request('https://www.k4studios.com/img/i-test/m.jpg?__k4delivery=test'),env,{waitUntil(){}});
  assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/jpeg');
  assert.equal(response.headers.get('Cache-Control'),'public, max-age=0, must-revalidate');
  assert.equal(await response.text(),'cached-jpeg');
 }finally{globalThis.caches=previous;}
});
test('production acquisition endpoint stays disabled by default',async()=>{
 const response=await proxy.fetch(new Request('https://www.k4studios.com/__k4img/view',{method:'POST'}),{},{});
 assert.equal(response.status,404);
});
