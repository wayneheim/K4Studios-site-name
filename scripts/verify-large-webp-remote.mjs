import fs from 'node:fs';import assert from 'node:assert/strict';import crypto from 'node:crypto';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';
const origin='https://k4-image-preview.wayneheim.workers.dev',store=createImageCloudflareClient(process.cwd()).objects('k4-images');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex'),rows=[];
for(const id of ['i-rTwWXgw','i-xpv7z8j','i-7Mzzbvp']){
 const pointer=JSON.parse((await store.get(`registry/${id}.json`)).toString());assert.equal(pointer.active.profile,'webp-s60-m50-l75-v2');
 const old=JSON.parse(fs.readFileSync(`tmp/image-migration/large-upgrade-backups/${id}-${pointer.source.checksum}-r${pointer.source.serial}.json`));
 assert.equal(await store.get(old.active.assets.l.key),null,'retired JPEG removed only after promotion');
 for(const slot of ['s','m','xl','x2'])assert.deepEqual(pointer.active.assets[slot],old.active.assets[slot]);
 for(const [slot,format]of [['l','webp'],['l','jpg'],['xl','jpg'],['m','webp']]){
  const url=`${origin}/img/${id}/${slot}.${format}?__k4delivery=r2-20261129`;
  const response=await fetch(url,{signal:AbortSignal.timeout(45000)}),bytes=Buffer.from(await response.arrayBuffer());
  assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),format==='webp'?'image/webp':'image/jpeg');
  assert.match(response.headers.get('cache-control'),/max-age=0/);assert.equal(response.headers.get('x-k4-revision'),`${pointer.source.checksum}-r${pointer.source.serial}`);
  if(format==='webp'||slot==='xl')assert.equal(sha(bytes),pointer.active.assets[slot].sha256);
  if(slot==='l'&&format==='jpg'){
   const fresh=await fetch(pointer.source.urls.l,{headers:{Accept:'image/jpeg','Cache-Control':'no-cache'},signal:AbortSignal.timeout(45000)});assert.equal(fresh.status,200);assert.equal(sha(bytes),sha(Buffer.from(await fresh.arrayBuffer())));
  }
  if(slot==='l'&&format==='webp'){
   const revalidated=await fetch(url,{headers:{'If-None-Match':response.headers.get('etag')}});assert.equal(revalidated.status,304);
   const stale=await fetch(url,{headers:{'If-None-Match':'"'+old.active.assets.l.sha256+'"'}});assert.equal(stale.status,200);await stale.body?.cancel();
  }
  rows.push({id,slot,format,status:response.status,bytes:bytes.length,source:response.headers.get('x-k4-image-source'),passed:true});
 }
}
const result={checkedAt:new Date().toISOString(),passed:true,productionChanged:false,rows};fs.writeFileSync('docs/large-webp75-remote-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
