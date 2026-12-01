// One bounded acceptance observation; the page's existing revision timer drives
// reloads. No refresh endpoint, build or site publish is triggered here.
import fs from 'node:fs';import assert from 'node:assert/strict';import {chromium} from 'playwright';
const file='docs/expedition-upload-test-WkSzw97.json',before=JSON.parse(fs.readFileSync(file)),key='WkSzw97',slug='fiddlers-green-2026';
const uploaded=before.observations.find(o=>o.kind==='source').image.timestamps.DateTimeUploaded;
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1300,height:1000}}),serverlessRequests=[];
try{
 page.on('request',r=>{const u=new URL(r.url());if(u.pathname.startsWith('/.netlify/functions/'))serverlessRequests.push(u.pathname);});
 const openedAt=new Date().toISOString();await page.goto('https://www.k4studios.com/Other/Expeditions/'+slug,{waitUntil:'networkidle'});
 const initiallyPresent=await page.locator('[data-image-id="'+key+'"]').count()>0;
 const remaining=Math.max(1000,Date.parse(uploaded)+480000-Date.now());
 await page.waitForFunction(id=>!!document.querySelector('[data-lightbox-open][data-image-id="'+id+'"]'),key,{timeout:remaining,polling:1000});
 const firstSeenAt=new Date().toISOString(),image=page.locator('[data-lightbox-open][data-image-id="'+key+'"] img');await image.scrollIntoViewIfNeeded();await image.evaluate(img=>img.decode());
 assert.equal(await image.evaluate(img=>img.naturalWidth>0),true);
 await page.locator('[data-lightbox-open][data-image-id="'+key+'"]').click();await page.waitForFunction(()=>{const i=document.querySelector('[data-lightbox-image]');return i?.complete&&i.naturalWidth>0;});
 const record={openedAt,initiallyPresent,firstSeenAt,uploadTimestamp:uploaded,elapsedSeconds:(Date.parse(firstSeenAt)-Date.parse(uploaded))/1000,openPageAutoUpdated:!initiallyPresent,thumbnailLoaded:true,lightboxLoaded:true,serverlessRequests,revision:await page.locator('meta[name="k4-expedition-revision"]').getAttribute('content')};
 const current=JSON.parse(fs.readFileSync(file));current.browser=record;fs.writeFileSync(file,JSON.stringify(current,null,2)+'\n');console.log(JSON.stringify(record));
}catch(error){const current=JSON.parse(fs.readFileSync(file));current.browserFailure={observedAt:new Date().toISOString(),reason:error.message};fs.writeFileSync(file,JSON.stringify(current,null,2)+'\n');throw error;}
finally{await browser.close();}
