// Bounded test-site requests. No crawl, warm loop, Merchant refresh, or review completion.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {chromium} from 'playwright';
const origin='https://image-r2-test-20261130--k4studios.netlify.app';
const auth=JSON.parse(fs.readFileSync('tmp/image-migration/preview-admin-auth.json'));
const authorization='Basic '+Buffer.from(auth.username+':'+auth.password).toString('base64');
const evidence={checkedAt:new Date().toISOString(),origin,requests:[],productionChanged:false};
async function call(path,options={}){
 const response=await fetch(origin+path,{...options,redirect:'manual',signal:AbortSignal.timeout(45000)});
 evidence.requests.push({path,method:options.method||'GET',status:response.status,location:response.headers.get('location'),cache:response.headers.get('cache-control'),netlifyFunction:response.headers.get('x-nf-function')});return response;
}
let response=await call('/__k4stats');assert.equal(response.status,401);await response.body?.cancel();
response=await call('/__k4stats',{headers:{Authorization:authorization}});assert.equal(response.status,200);assert.match(await response.text(),/image-manager-open/);
response=await call('/__k4stats/images/summary',{headers:{Authorization:authorization}});assert.equal(response.status,200);
const summary=await response.json();assert.equal(summary.catalog.galleries.length,54);assert.equal(summary.progress.total,3179);assert.equal(summary.budget.cloudflareTransformsUsed,0);
evidence.manager={galleries:54,progress:summary.progress,runnerConnected:Date.now()-Date.parse(summary.runnerLastSeenAt)<120000};assert.ok(evidence.manager.runnerConnected);
const db=new DatabaseSync('tmp/image-migration/registry.sqlite',{readOnly:true});
const sample=db.prepare("SELECT image_id,galleries FROM migration_images WHERE state='ready' ORDER BY updated_at DESC LIMIT 1").get();db.close();
const view={imageId:sample.image_id,gallery:JSON.parse(sample.galleries)[0],surface:'chapter',size:'l',loaded:true,visible:true};
const viewOptions=body=>({method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
response=await call('/__k4img/view',viewOptions(view));assert.equal(response.status,200);assert.equal((await response.json()).state,'ready');
response=await call('/__k4img/view',{...viewOptions(view),headers:{...viewOptions(view).headers,Purpose:'prefetch'}});assert.equal((await response.json()).state,'ignored');
response=await call('/__k4img/view',viewOptions({...view,imageId:'i-noteligible'}));assert.equal((await response.json()).state,'ineligible');
for(const [slot,extension,type] of [['m','webp','image/webp'],['l','jpg','image/jpeg']]){
 response=await call(`/img/${sample.image_id}/${slot}.${extension}?__k4delivery=r2-20261129`);assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),type);assert.equal(response.headers.get('x-k4-image-source'),'r2');assert.match(response.headers.get('cache-control'),/max-age=0/);await response.body?.cancel();
}
response=await call(`/img/${sample.image_id}/x2.jpg`);assert.equal(response.status,404);await response.body?.cancel();
response=await fetch('https://k4-image-preview.wayneheim.workers.dev/objects/registry/'+sample.image_id+'.json',{redirect:'manual',signal:AbortSignal.timeout(30000)});assert.equal(response.status,404);await response.body?.cancel();
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({httpCredentials:{...auth,origin},viewport:{width:1200,height:900}});
 const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(origin+'/__k4stats',{waitUntil:'load'});await page.locator('#image-manager-open').click();
 await page.waitForFunction(()=>document.querySelectorAll('#image-manager-gallery option').length===55);
 const gallery=summary.catalog.galleries.slice().sort((a,b)=>a.images-b.images)[0];
 await page.locator('#image-manager-gallery').selectOption(gallery.id);
 assert.equal(await page.locator('#image-manager-scan').isEnabled(),true);
 // One deliberate four-image manual scan tests the real durable queue. It
 // waits behind the running batch; this does not confirm the quarterly review.
 const scanResponse=page.waitForResponse(r=>r.url().endsWith('/__k4stats/images/scan')&&r.request().method()==='POST');
 await page.locator('#image-manager-scan').click();const scanned=await scanResponse;assert.equal(scanned.status(),202);const job=(await scanned.json()).job;
 evidence.scanJob={id:job.id,gallery:job.gallery,state:job.state,images:gallery.images};assert.equal(gallery.images,4);
 await page.locator('#image-manager-message').filter({hasText:'Queued.'}).waitFor();
 await page.screenshot({path:'tmp/image-migration/hosted-image-manager.png'});assert.deepEqual(errors,[]);
 evidence.browser={passed:true,errors};await context.close();
}finally{await browser.close();}
evidence.passed=true;
fs.writeFileSync('docs/image-overnight-hosted-2026-11-30.json',JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({passed:true,requests:evidence.requests.length,progress:evidence.manager.progress,scanJob:evidence.scanJob}));
