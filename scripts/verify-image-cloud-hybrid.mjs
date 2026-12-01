import fs from 'node:fs';import assert from 'node:assert/strict';import {chromium} from 'playwright';
const config=JSON.parse(fs.readFileSync('tmp/image-migration/cloud/deployment.json')),control=JSON.parse(fs.readFileSync('tmp/image-migration/cloud/auth.json')),admin=JSON.parse(fs.readFileSync('tmp/image-migration/preview-admin-auth.json'));
const gallery='Galleries/Fine-Art-Photography/Landscapes/By-Location/South/Gallery',site='https://image-r2-test-20261130--k4studios.netlify.app',worker='https://k4-image-preview.wayneheim.workers.dev';
const adminHeaders={Authorization:'Basic '+Buffer.from(admin.username+':'+admin.password).toString('base64')},cloudHeaders={Authorization:'Bearer '+control.token};
const cloudStatus=async()=>{const response=await fetch(config.origin+'/status',{headers:cloudHeaders,signal:AbortSignal.timeout(30000)});assert.equal(response.status,200);return response.json();};
const before=await cloudStatus();assert.equal(before.enabled,true);
const created=await fetch(worker+'/__k4stats/images/batch',{method:'POST',headers:{...adminHeaders,Origin:site,'Content-Type':'application/json'},body:JSON.stringify({gallery,approved:true}),signal:AbortSignal.timeout(30000)});assert.equal(created.status,202);const cloudJob=(await created.json()).job;
const pumped=await fetch(config.origin+'/pump',{method:'POST',headers:cloudHeaders,signal:AbortSignal.timeout(30000)});assert.equal(pumped.status,200);await pumped.body?.cancel();
let completed;for(let attempt=0;attempt<60;attempt++){
 const response=await fetch(worker+'/__k4stats/images/summary',{headers:adminHeaders,signal:AbortSignal.timeout(30000)});assert.equal(response.status,200);const summary=await response.json();const job=summary.jobs.find(job=>job.id===cloudJob.id);
 if(job?.state==='completed'){completed=job;assert.equal(summary.runnerMode,'cloud');break;}if(job?.state==='failed')throw Error('Cloud queue test failed: '+job.error);await new Promise(resolve=>setTimeout(resolve,1000));
}assert.ok(completed,'Native queue must complete without a local automatic runner');assert.equal(completed.checked,4);assert.equal(completed.failed,0);
const browser=await chromium.launch({headless:true});let localJob;
try{
 const page=await browser.newPage({viewport:{width:1100,height:900}});assert.equal((await page.goto('http://127.0.0.1:4340',{waitUntil:'load'})).status(),200);
 await page.locator('#image-manager-open').click();await page.locator('#image-manager-gallery').selectOption(gallery);
 assert.equal(await page.locator('#image-manager-batch').textContent(),'Approve local gallery batch');
 const queued=page.waitForResponse(response=>response.url()==='http://127.0.0.1:4340/__k4stats/images/batch'&&response.request().method()==='POST');await page.locator('#image-manager-batch').click();const response=await queued;assert.equal(response.status(),202);localJob=(await response.json()).job;
 let finished=false;for(let attempt=0;attempt<60;attempt++){
  const summaryResponse=await fetch('http://127.0.0.1:4340/__k4stats/images/summary');assert.equal(summaryResponse.status,200);const summary=await summaryResponse.json(),job=summary.jobs.find(job=>job.id===localJob.id);
  if(job?.state==='completed'){localJob=job;finished=true;assert.equal(summary.runnerMode,'local');break;}if(job?.state==='failed')throw Error('Local batch test failed: '+job.error);await new Promise(resolve=>setTimeout(resolve,500));
 }assert.ok(finished,'Local utility must complete a manual batch while cloud mode is selected');
}finally{await browser.close();}
const after=await cloudStatus();assert.equal(after.budget.cloudflareTransformsUsed,before.budget.cloudflareTransformsUsed,'Neither already-ready batch should spend transformations');
const report={checkedAt:new Date().toISOString(),passed:true,cloud:{jobId:cloudJob.id,result:completed.result,nativeQueue:true,localAutomaticRunnerRequired:false},local:{jobId:localJob.id,result:localJob.result,utility:'http://127.0.0.1:4340',encoder:'Sharp',cloudTransformsUsed:0},budget:after.budget,productionChanged:false};fs.writeFileSync('docs/image-cloud-hybrid-2026-11-30.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
