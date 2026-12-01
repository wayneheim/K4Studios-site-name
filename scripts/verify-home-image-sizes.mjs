// Local URL-selection/failure regression checks. No hosted functions or encoders.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {chromium} from 'playwright';
const origin=process.env.HOME_IMAGE_TEST_ORIGIN||'http://127.0.0.1:4322';
const evidencePath=process.env.HOME_IMAGE_TEST_EVIDENCE||'docs/image-home-size-verification-2026-11-30.json';
let allowExistingVideoWarning=false;
if(origin==='http://127.0.0.1:4343'){
 const proof=JSON.parse(fs.readFileSync('docs/image-home-hydration-isolation-2026-11-30.json','utf8'));
 const before=proof.find(row=>row.origin==='http://127.0.0.1:4342');
 const after=proof.find(row=>row.origin===origin);
 allowExistingVideoWarning=before?.videoSourceSha256===after?.videoSourceSha256&&[before,after].every(row=>row?.results.find(result=>result.target==='VideoModalCta')?.errors.length===1&&row.results.filter(result=>result.target!=='VideoModalCta').every(result=>result.errors.length===0));
 assert.ok(allowExistingVideoWarning,'Any accepted pre-existing warning requires isolated baseline proof');
}
const fixture=await sharp({create:{width:600,height:415,channels:3,background:'#b8aca0'}}).jpeg().toBuffer();
const webp=await sharp(fixture).webp({quality:50}).toBuffer();
const browser=await chromium.launch({headless:true});
const results=[];
const slotOf=url=>url.pathname.match(/^\/img\/i-[^/]+\/(s|m|l|xl|src)(?:\/|\.)/i)?.[1]||'l';
try{
 for(const [name,width,dpr,failure] of [['desktop',1350,1,'none'],['desktop-retina',1350,2,'none'],['mobile-retina',390,3,'none'],['medium-jpeg-recovery',1350,2,'webp'],['large-last-resort',1350,2,'medium'],['missing-all-no-loop',1350,2,'all']]){
  const context=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:dpr});
  const requests=[],errors=[];
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin===origin&&url.pathname.startsWith('/img/')){
    const slot=slotOf(url),format=/\.webp$/i.test(url.pathname)?'webp':'jpeg';
    const target=url.pathname.includes('/i-7Mzzbvp/');
    const fail=target&&(failure==='all'||failure==='medium'&&slot==='m'||failure==='webp'&&slot==='m'&&format==='webp');
    requests.push({path:url.pathname,slot,format,target,status:fail?404:200});
    await route.fulfill(fail?{status:404,body:''}:{status:200,contentType:'image/'+format,body:format==='webp'?webp:fixture});return;
   }
   if(url.origin!==origin||request.method()!=='GET'||/^\/(__k4|_state|edge-event|\.netlify\/functions)/.test(url.pathname)){
    await route.fulfill({status:url.pathname.includes('/.netlify/functions/')?404:204,body:''});return;
   }
   await route.continue();
  });
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin,{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>document.querySelectorAll('.carousel-track img').length>=6);
  const featured=page.locator('.featured-collection-widget img.fc-image--base:visible').first();
  await featured.scrollIntoViewIfNeeded();
  await page.waitForFunction(({mode})=>{
   const image=[...document.querySelectorAll('.featured-collection-widget img.fc-image--base')].find(i=>i.getBoundingClientRect().width>0);
   if(!image||!image.complete)return false;
   const src=image.currentSrc||image.src;
   return mode==='all'?!image.naturalWidth&&!/\/m\//.test(src):image.naturalWidth>0&&(mode==='medium'?!/\/m\//.test(src):mode==='webp'?/\/m\/.*\.jpg(?:\?|$)/.test(src):/\/m\/.*\.webp(?:\?|$)/.test(src));
  },{mode:failure},{timeout:20000});
  for(let i=0;i<12;i++){await page.evaluate(()=>scrollBy(0,innerHeight*.8));await page.waitForTimeout(40);}
  await page.waitForTimeout(400);
  if(failure==='none'){
   assert.ok(!requests.some(r=>['l','xl','src'].includes(r.slot)),name+' no large downloads');
   const slots=await page.locator('.carousel img,.sidebar-thumbnails img,.mobile-inline-img').evaluateAll(images=>images.map(image=>{
    const r=image.getBoundingClientRect();
    return {src:image.currentSrc||image.src,loaded:image.complete&&image.naturalWidth>0,visible:r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth};
   }));
   assert.ok(slots.length>0);
   assert.ok(slots.every(image=>/\/m\//.test(image.src)&&(!image.visible||image.loaded)),name+' previews use M and visible images decode');
   if(width<768)assert.equal(await page.locator('.sidebar-thumbnails img').count(),0,'Hidden desktop sidebar does not fetch images');
  }
  const attempts=requests.filter(r=>r.target);
  if(failure==='webp'){
   assert.ok(attempts.some(r=>r.slot==='m'&&r.format==='webp'&&r.status===404));
   assert.ok(attempts.some(r=>r.slot==='m'&&r.format==='jpeg'&&r.status===200));
   assert.ok(!attempts.some(r=>r.slot==='l'));
  }
  if(['medium','all'].includes(failure)){
   const large=attempts.findIndex(r=>r.slot==='l');
   assert.ok(large>0&&attempts.slice(0,large).some(r=>r.slot==='m'&&r.format==='jpeg'&&r.status===404));
   assert.ok(!attempts.some(r=>['xl','src'].includes(r.slot)));
   // Hydration can replace the SSR filename with a second semantic filename
   // for the same artwork. Each distinct M candidate may try its JPEG and L
   // fallback once; counting the two candidates as one made this check flaky.
   const candidates=new Set(attempts.filter(r=>r.slot==='m'&&r.format==='webp').map(r=>r.path)).size;
   const pathCounts=attempts.reduce((all,r)=>(all[r.path]=(all[r.path]||0)+1,all),{});
   assert.ok(candidates>0&&attempts.length<=3*candidates&&Object.values(pathCounts).every(count=>count<=candidates),'No fallback retry loop: '+JSON.stringify(attempts));
  }
  if(name==='mobile-retina'){
   const originalCount=await page.locator('.mobile-inline-img').count();
   await page.setViewportSize({width:768,height:900});
   await page.waitForFunction(()=>document.querySelectorAll('.sidebar-thumbnails img').length>0&&document.querySelectorAll('.mobile-inline-img').length===0);
   await page.setViewportSize({width:390,height:900});
   await page.waitForFunction(()=>document.querySelectorAll('.sidebar-thumbnails img').length===0&&document.querySelectorAll('.mobile-inline-img').length>0);
   const count=await page.locator('.mobile-inline-img').count();
   assert.equal(count,originalCount,'Responsive change does not duplicate inserted images');
  }
  const existingWarnings=allowExistingVideoWarning?errors.filter(error=>/Minified React error #418;/.test(error)):[];
  const unexpectedErrors=errors.filter(error=>!existingWarnings.includes(error));
  assert.equal(unexpectedErrors.length,0,'No new browser runtime errors: '+unexpectedErrors.join('; '));
  assert.ok(existingWarnings.length<=1,'No increase in pre-existing video hydration warnings');
  results.push({name,width,dpr,failure,counts:requests.reduce((all,r)=>(all[r.slot]=(all[r.slot]||0)+1,all),{}),targetAttempts:attempts,errors,existingWarnings,unexpectedErrors,passed:true});
  console.log('PASS homepage sizes: '+name);
  await context.close();
 }
 fs.writeFileSync(evidencePath,JSON.stringify({checkedAt:new Date().toISOString(),origin,hostedFunctionInvocations:0,fixture:'synthetic JPEG/WebP; URL and fallback behavior only',results,passed:true},null,2)+'\n');
}finally{await browser.close();}
