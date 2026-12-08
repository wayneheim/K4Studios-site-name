import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import crypto from 'node:crypto';
import {storyData} from '../src/data/Other/Stories/Narrative-Western-Art-V1.mjs';

const args=process.argv.slice(2),option=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
const origin=option('--origin','http://127.0.0.1:4326');
const output=option('--output','tmp/narrative-show-repair-2026-12-04/localhost-verification.json');
const expectR2=args.includes('--expect-r2');
const slides=storyData.filter(i=>['show','normal'].includes(i.visibility));
const browser=await chromium.launch(),results=[],requests=[],failures=[],fallbackChecks=[];
try{
 for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:1000},hasTouch:mobile,isMobile:mobile});
  const page=await context.newPage();
  page.on('response',response=>{
   const pathname=new URL(response.url()).pathname;
   if(pathname.startsWith('/img/'))requests.push({url:response.url(),status:response.status(),source:response.headers()['x-k4-image-source']||'proxy-fallback'});
   if(response.status()>=400&&/^\/(?:img|_astro)\//.test(pathname))failures.push({url:response.url(),status:response.status()});
  });
  page.on('pageerror',error=>failures.push({error:error.message}));
  const response=await page.goto(origin+'/Other/Show/Narrative-Western-Art-V1',{waitUntil:'domcontentloaded'});assert.equal(response.status(),200);
  await page.getByRole('button',{name:'Begin Story',exact:true}).click();
  const rail=page.locator('.presentation-rail-scroll button:has(img)');await rail.first().waitFor({timeout:30000});assert.equal(await rail.count(),slides.length);
  const checked=[];
  for(const [index,slide] of slides.entries()){
   if(index)await rail.nth(index).click();
   await page.waitForFunction(id=>{const i=document.querySelector('img[data-narration-zoom="true"]');return i?.getAttribute('src')?.includes('/'+id+'/')&&i.complete&&i.naturalWidth>100;},slide.id,{timeout:45000});
   const image=await page.locator('img[data-narration-zoom="true"]').evaluate(i=>({src:i.currentSrc,width:i.naturalWidth,height:i.naturalHeight}));
   if(expectR2){assert.match(image.src,/\.webp(?:\?|$)/);assert.ok(requests.some(r=>r.url===image.src&&r.source==='r2'),slide.id+' served from R2');}
   let narrationPlaying=false;
   if([0,1,slides.length-1].includes(index)){
    await page.locator('button[title="Play audio"]').click();
    await page.waitForFunction(expected=>[...document.querySelectorAll('audio')].some(a=>a.currentSrc===expected&&!a.paused&&a.currentTime>.15),new URL(slide.audioSrc).href,{timeout:25000});
    narrationPlaying=true;
   }
   checked.push({id:slide.id,title:slide.title,...image,narrationPlaying});
  }
  await page.waitForFunction(()=>[...document.querySelectorAll('.presentation-rail-scroll img')].every(i=>i.complete&&i.naturalWidth>0),{},{timeout:45000});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Show fits viewport');
  await page.screenshot({path:output.replace(/\.json$/,mobile?'-mobile.png':'-desktop.png')});
  if(expectR2){
   await rail.nth(slides.findIndex(i=>i.id==='i-DctTrNG')).click();
   await page.waitForFunction(()=>document.querySelector('img[data-narration-zoom="true"]')?.src.includes('/i-DctTrNG/'));
   await page.route('**/img/i-DctTrNG/*.webp*',route=>route.abort());
   const jpegResponse=page.waitForResponse(r=>r.url().includes('/i-DctTrNG/')&&r.url().includes('__k4fallbacktest=')&&/\.jpg(?:\?|$)/.test(r.url()));
   await page.locator('img[data-narration-zoom="true"]').evaluate(i=>{const url=new URL(i.src);url.searchParams.set('__k4fallbacktest',String(Date.now()));i.src=url.href;});
   const jpeg=await jpegResponse;
   await page.waitForFunction(()=>{const i=document.querySelector('img[data-narration-zoom="true"]');return i?.src.includes('.jpg')&&i.complete&&i.naturalWidth>100;});
   const bytes=await jpeg.body(),expected=fs.readFileSync('tmp/narrative-show-repair-2026-12-04/buffalo-current-api.jpg');
   assert.equal(jpeg.status(),200);assert.match(jpeg.headers()['content-type'],/^image\/jpeg/);
   assert.ok(bytes.equals(expected),'JPEG fallback matches the clean current API photograph exactly');
   fallbackChecks.push({mobile,status:200,cleanApiBytesMatch:true,sha256:crypto.createHash('sha256').update(bytes).digest('hex')});
   await page.screenshot({path:output.replace(/\.json$/,mobile?'-clean-fallback-mobile.png':'-clean-fallback-desktop.png')});
  }
  results.push({mobile,slides:checked,thumbnailsLoaded:await rail.count(),narrationSamples:3});console.log(JSON.stringify({mobile,slidesLoaded:checked.length,thumbnailsLoaded:await rail.count(),narrationSamples:3}));await context.close();
 }
 assert.deepEqual(failures,[],'All show images and scripts load');
 assert.ok(requests.some(r=>r.source==='r2'),'Stored images still use R2');
 const report={checkedAt:new Date().toISOString(),origin,expectR2,passed:true,results,requests,failures,fallbackChecks};fs.writeFileSync(output,JSON.stringify(report,null,2));
}catch(error){fs.writeFileSync(output,JSON.stringify({checkedAt:new Date().toISOString(),origin,passed:false,error:error.message,results,requests,failures},null,2));throw error;}finally{await browser.close();}
