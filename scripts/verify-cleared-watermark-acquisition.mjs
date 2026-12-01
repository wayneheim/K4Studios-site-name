// A real formerly-held image: visible chapter -> durable queue -> local runner
// -> verified R2 WebP. One hosted chapter render; analytics/preloads are blocked.
import fs from 'node:fs';import assert from 'node:assert/strict';import crypto from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {chromium} from 'playwright';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';import {currentImageReady} from '../cloudflare-worker/src/images/acquisition.js';
const id=process.argv[2]||'i-gd64pg2',origin='https://image-r2-test-20261130--k4studios.netlify.app';
const db=new DatabaseSync('tmp/image-migration/registry.sqlite',{readOnly:true});
const held=db.prepare("SELECT image_id,galleries FROM migration_images WHERE state!='ready' AND last_error='Source derivative is watermarked'").all();db.close();
assert.ok(held.some(row=>row.image_id===id));
const baselineFile='tmp/image-migration/watermark-retry-baseline.json';
if(!fs.existsSync(baselineFile))fs.writeFileSync(baselineFile,JSON.stringify({startedAt:new Date().toISOString(),held},null,2)+'\n');
const baseline=JSON.parse(fs.readFileSync(baselineFile));
const gallery='/'+JSON.parse(baseline.held.find(row=>row.image_id===id).galleries)[0];
const store=createImageCloudflareClient(process.cwd()).objects('k4-images');assert.equal(await store.get('registry/'+id+'.json'),null,'Controlled image has never been migrated');
const browser=await chromium.launch({headless:true});const report={startedAt:new Date().toISOString(),imageId:id,originalHeld:held.length,hostedChapterRenders:1,productionChanged:false,passed:false};
try{
 const context=await browser.newContext({viewport:{width:1350,height:1100}});let viewPosts=0;
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===origin&&url.pathname==='/__k4img/view'){viewPosts++;return route.continue();}
  if(url.origin!==origin||request.method()!=='GET'||/^\/(__k4|_state|edge-event|\.netlify\/functions)/.test(url.pathname))return route.fulfill({status:204,body:''});
  if(request.isNavigationRequest()){
   const response=await route.fetch();let html=await response.text();
   html=html.replace(/<astro-island\b[^>]*>[\s\S]*?<\/astro-island>/g,chunk=>/component-url="[^"]*Chapter(?:Gallery|-)/.test(chunk.match(/^<astro-island\b[^>]*>/)?.[0]||'')?chunk:chunk.replace(/^<astro-island/,'<div').replace(/<\/astro-island>$/,'</div>'));
   return route.fulfill({response,body:html});
  }
  if(url.pathname.startsWith('/img/')&&!url.pathname.startsWith('/img/'+id+'/'))return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"/>'});
  return route.continue();
 });
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const enrollment=page.waitForResponse(response=>new URL(response.url()).pathname==='/__k4img/view',{timeout:45000});
 assert.equal((await page.goto(origin+gallery+'/'+id,{waitUntil:'load'})).status(),200);
 const photo=page.locator('img.chapter-image-mobile:visible').first();await photo.waitFor();await photo.evaluate(image=>image.scrollIntoView({block:'center',behavior:'instant'}));
 await page.waitForFunction(()=>[...document.querySelectorAll('img.chapter-image-mobile')].some(image=>image.complete&&image.naturalWidth>0),{},{timeout:15000});
 const jpeg=await photo.getAttribute('src');assert.match(jpeg,/\.jpg\?/);report.firstViewFormat='jpeg fallback';
 const response=await enrollment;assert.equal(response.status(),202);report.enrollment=await response.json();assert.equal(report.enrollment.state,'queued');assert.equal(report.enrollment.queued,true);
 let pointer;for(let attempt=0;attempt<36;attempt++){
  const raw=await store.get('registry/'+id+'.json');if(raw){const value=JSON.parse(raw.toString());if(currentImageReady(value)){pointer=value;break;}}
  await new Promise(resolve=>setTimeout(resolve,5000));
 }
 assert.ok(pointer,'Connected runner publishes the queued image within three minutes');
 const webp=new URL(jpeg,origin);webp.pathname=webp.pathname.replace(/\.jpg$/i,'.webp');
 const loaded=page.waitForResponse(response=>response.url()===webp.href);
 await photo.evaluate((image,src)=>{image.src=src;},webp.href);const served=await loaded;assert.equal(served.status(),200);
 const headers=await served.allHeaders();assert.equal(headers['content-type'],'image/webp');assert.equal(headers['x-k4-image-source'],'r2');
 await page.waitForFunction(src=>[...document.querySelectorAll('img.chapter-image-mobile')].some(image=>image.src===src&&image.complete&&image.naturalWidth>0),webp.href,{timeout:15000});assert.equal(crypto.createHash('sha256').update(await served.body()).digest('hex'),pointer.active.assets.l.sha256);
 assert.equal(pointer.active.assets.l.quality,75);assert.ok(Object.values(pointer.active.assets).every(asset=>asset.watermarked===false));assert.equal(viewPosts,1);assert.deepEqual(errors,[]);
 report.profile=pointer.active.profile;report.nextViewFormat='L WebP from R2';report.visibleViewPosts=viewPosts;report.slots=Object.keys(pointer.active.assets);report.passed=true;
}finally{
 await browser.close();report.checkedAt=new Date().toISOString();fs.writeFileSync('docs/watermark-cleared-acquisition-'+id+'-2026-11-30.json',JSON.stringify(report,null,2)+'\n');
}
console.log(JSON.stringify(report));
