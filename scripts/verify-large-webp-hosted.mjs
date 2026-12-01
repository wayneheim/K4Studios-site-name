// One hosted chapter render; image/proxy/static checks do not invoke Netlify SSR.
import fs from 'node:fs';import assert from 'node:assert/strict';import {chromium} from 'playwright';
const origin='https://image-r2-test-20261130--k4studios.netlify.app';
const route='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color/i-rTwWXgw';
const browser=await chromium.launch({headless:true}),responses=new Map(),errors=[];
try{
 const context=await browser.newContext({viewport:{width:1350,height:1100}});
 await context.route('**/*',async interceptor=>{
  const request=interceptor.request(),url=new URL(request.url());
  if(url.origin!==origin||request.method()!=='GET'||/^\/(__k4|_state|edge-event|\.netlify\/functions)/.test(url.pathname))return interceptor.fulfill({status:204,body:''});
  if(request.isNavigationRequest()&&url.pathname===route){
   const response=await interceptor.fetch();let html=await response.text();
   html=html.replace(/<astro-island\b[^>]*>[\s\S]*?<\/astro-island>/g,chunk=>/component-url="[^"]*Chapter(?:Gallery|-)/.test(chunk.match(/^<astro-island\b[^>]*>/)?.[0]||'')?chunk:chunk.replace(/^<astro-island/,'<div').replace(/<\/astro-island>$/,'</div>'));
   return interceptor.fulfill({response,body:html});
  }
  if(url.pathname.startsWith('/img/')&&!url.pathname.startsWith('/img/i-rTwWXgw/'))return interceptor.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"/>'});
  return interceptor.continue();
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('response',response=>{if(response.url().includes('/img/i-rTwWXgw/'))responses.set(response.url(),response);});
 assert.equal((await page.goto(origin+route,{waitUntil:'load'})).status(),200);
 const image=page.locator('img.chapter-image-mobile:visible').first();await image.waitFor();
 await image.evaluate(async i=>{if(!i.complete||!i.naturalWidth)await i.decode();});
 const src=await image.getAttribute('src');assert.match(src,/\.webp\?/);
 const served=responses.get(new URL(src,origin).href);assert.ok(served);assert.equal(served.status(),200);
 const headers=await served.allHeaders();assert.equal(headers['content-type'],'image/webp');assert.equal(headers['x-k4-image-source'],'r2');
 await image.scrollIntoViewIfNeeded();await page.screenshot({path:'tmp/image-migration/large-webp-hosted-chapter.png'});
 await page.locator('[data-zoom-btn]:visible').first().click();await page.waitForFunction(()=>document.body.classList.contains('zoom-open'));
 await page.waitForFunction(()=>[...document.images].some(i=>/\/xl\.jpg\?/.test(i.currentSrc)&&i.complete&&i.naturalWidth>0));
 const xl=[...responses.values()].find(response=>new URL(response.url()).pathname.endsWith('/xl.jpg'));assert.ok(xl);assert.equal((await xl.allHeaders())['content-type'],'image/jpeg');assert.equal((await xl.allHeaders())['x-k4-image-source'],'r2');
 await page.getByRole('button',{name:'Exit',exact:true}).click();
 assert.deepEqual(errors,[]);
 assert.equal((await page.goto(origin+'/image-preview/large-webp/',{waitUntil:'load'})).status(),200);
 await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));assert.equal(await page.locator('img').count(),6);
 await page.locator('#toggle').click();assert.equal(await page.locator('body').getAttribute('class'),'original');
 const home=await fetch(origin+'/');assert.equal(home.status,200);assert.match(await home.text(),/\/m\/[^"\s]+\.webp/);
 const report={checkedAt:new Date().toISOString(),passed:true,origin,hostedChapterRenders:1,chapter:{format:'L WebP',source:'r2'},zoom:{format:'XL JPEG',source:'r2'},comparison:{pairs:3,toggleWorks:true},homepageStatus:200,errors,productionChanged:false};
 fs.writeFileSync('docs/large-webp-hosted-2026-11-30.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await browser.close();}
