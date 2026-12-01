// Real browser caching of the actual icon files, with JavaScript disabled.
// External DNS is blocked; no hosted page, analytics, or function calls occur.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:4344';
const route='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color/all';
const browser=await chromium.launch({headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
const rows=[];
try{
 for(const width of [1350,390]){
  const context=await browser.newContext({javaScriptEnabled:false,viewport:{width,height:900}});
  const page=await context.newPage(),cdp=await context.newCDPSession(page);await cdp.send('Network.enable');
  let phase='first';const responses=[],cachedRequests=[];
  cdp.on('Network.responseReceived',event=>{if(event.response.url.includes('/jumpbar/'))responses.push({phase,id:event.requestId,url:event.response.url,status:event.response.status,fromDiskCache:event.response.fromDiskCache});});
  cdp.on('Network.requestServedFromCache',event=>cachedRequests.push({phase,id:event.requestId}));
  await page.goto(origin+route,{waitUntil:'load'});
  const images=page.locator('.dock-track img');assert.equal(await images.count(),31);
  assert.ok(await images.evaluateAll(items=>items.every(i=>i.getAttribute('src')?.startsWith('/jumpbar/')&&!i.hasAttribute('data-dock-src'))),'Every icon works without a JavaScript loader');
  await page.locator('.dock-track').scrollIntoViewIfNeeded();
  for(const left of [0,100000]){await page.locator('.dock-track').evaluate((track,left)=>track.scrollTo({left,behavior:'instant'}),left);await page.waitForTimeout(500);}
  assert.ok(await images.evaluateAll(items=>items.every(i=>i.complete&&i.naturalWidth>0)),'All icon files decode without JavaScript');
  phase='refresh';await page.reload({waitUntil:'load'});await page.locator('.dock-track').scrollIntoViewIfNeeded();
  for(const left of [0,100000]){await page.locator('.dock-track').evaluate((track,left)=>track.scrollTo({left,behavior:'instant'}),left);await page.waitForTimeout(500);}
  assert.ok(await images.evaluateAll(items=>items.every(i=>i.complete&&i.naturalWidth>0)),'Refresh has no broken icons');
  assert.ok(responses.every(r=>r.status===200));
  const iconCacheHits=responses.filter(r=>r.phase==='refresh'&&(r.fromDiskCache||cachedRequests.some(c=>c.phase==='refresh'&&c.id===r.id))).length;
  assert.ok(iconCacheHits>0,'Refresh reuses actual browser-cached icons');
  rows.push({width,javaScriptEnabled:false,icons:31,iconCacheHits,totalRefreshIconResponses:responses.filter(r=>r.phase==='refresh').length,passed:true});
  await context.close();
 }
 fs.writeFileSync('docs/jumpbar-browser-cache-2026-11-30.json',JSON.stringify({checkedAt:new Date().toISOString(),origin,hostedRequests:0,rows,passed:true},null,2)+'\n');console.log(JSON.stringify(rows,null,2));
}finally{await browser.close();}
