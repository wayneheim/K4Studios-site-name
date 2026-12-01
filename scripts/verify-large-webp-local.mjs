// Actual compiled chapter, zoom and slideshow; local requests only.
import fs from 'node:fs';import assert from 'node:assert/strict';import {chromium} from 'playwright';import sharp from 'sharp';
const origin='http://127.0.0.1:4344',gallery='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color';
const jpeg=await sharp({create:{width:576,height:768,channels:3,background:'#a99885'}}).jpeg().toBuffer();
const webp=await sharp(jpeg).webp({quality:75}).toBuffer();
const browser=await chromium.launch({headless:true}),rows=[];
try{for(const missing of [false,true]){
 const context=await browser.newContext({viewport:{width:1350,height:1100}}),requests=[],views=[],errors=[];
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.pathname==='/__k4img/view'){views.push(JSON.parse(request.postData()));return route.fulfill({status:200,contentType:'application/json',body:'{"state":"ready"}'});}
  if(url.origin!==origin||request.method()!=='GET'||/^\/(__k4|_state|edge-event|\.netlify\/functions)/.test(url.pathname))return route.fulfill({status:204,body:''});
  if(request.isNavigationRequest()){
   const response=await route.fetch();let html=await response.text();
   html=html.replace(/<astro-island\b[^>]*>[\s\S]*?<\/astro-island>/g,chunk=>/component-url="[^"]*Chapter(?:Gallery|-)/.test(chunk.match(/^<astro-island\b[^>]*>/)?.[0]||'')?chunk:chunk.replace(/^<astro-island/,'<div').replace(/<\/astro-island>$/,'</div>'));
   return route.fulfill({response,body:html});
  }
  if(url.pathname.startsWith('/img/')){
   const slot=url.pathname.match(/^\/img\/i-[^/]+\/(s|m|l|xl|src)(?:\/|\.)/)?.[1]||'l',format=url.pathname.endsWith('.webp')?'webp':'jpeg';
   const status=missing&&slot==='l'&&format==='webp'?404:200;
   requests.push({path:url.pathname,slot,format,status});
   return route.fulfill({status,contentType:status===404?'text/plain':format==='webp'?'image/webp':'image/jpeg',body:status===404?Buffer.from('not ready'):format==='webp'?webp:jpeg});
  }
  return route.continue();
 });
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
 assert.equal((await page.goto(origin+gallery+'/i-rTwWXgw',{waitUntil:'load'})).status(),200);
 const image=page.locator('img.chapter-image-mobile:visible').first();await image.waitFor();
 await image.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
 await page.waitForFunction(()=>{const image=document.querySelector('img.chapter-image-mobile');return image?.complete&&image.naturalWidth>0;});
 assert.match(await image.getAttribute('src'),missing?/\.jpg\?/:/\.webp\?/);
 await page.waitForFunction(()=>document.querySelector('[data-zoom-btn]')!==null);
 await image.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
 for(let i=0;i<30&&!views.length;i++)await page.waitForTimeout(100);
 assert.equal(views.length,1,'visible L enrolls once after WebP or JPEG fallback');
 await page.locator('[data-zoom-btn]:visible').first().click();
 await page.waitForFunction(()=>document.body.classList.contains('zoom-open'));
 await page.waitForFunction(()=>[...document.images].some(image=>/\/xl\.jpg\?/.test(image.currentSrc)&&image.complete&&image.naturalWidth>0));
 assert.ok(requests.some(r=>r.slot==='xl'&&r.format==='jpeg'));assert.ok(!requests.some(r=>r.slot==='xl'&&r.format==='webp'));
 await page.getByRole('button',{name:'Exit',exact:true}).click();
 await page.waitForFunction(()=>!document.body.classList.contains('zoom-open'));
 await page.locator('[data-slideshow-btn]:visible').first().click();
 await page.locator('.gallery-slideshow img').waitFor({state:'visible',timeout:15000});
 assert.match(await page.locator('.gallery-slideshow img').getAttribute('src'),/\/xl\.jpg\?/);
 await page.mouse.move(30,30); // Reveal controls after the three-second intro.
 await page.getByRole('button',{name:'Exit slideshow',exact:true}).click();
 await page.waitForTimeout(300);assert.equal(views.length,1,'zoom, slideshow and their preloaders do not enroll');
 assert.deepEqual(errors,[]);
 const large=requests.filter(r=>r.slot==='l'&&r.path.includes('/i-rTwWXgw/'));
 if(missing){assert.ok(large.some(r=>r.format==='webp'&&r.status===404));assert.ok(large.some(r=>r.format==='jpeg'&&r.status===200));}
 rows.push({missingLWebp:missing,chapterFormat:missing?'jpeg fallback':'webp',zoomFormat:'jpeg',slideshowFormat:'jpeg',enrollments:views.length,passed:true});
 await context.close();
 }
 const result={checkedAt:new Date().toISOString(),passed:true,hostedFunctionInvocations:0,rows};fs.writeFileSync('docs/large-webp-local-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await browser.close();}
