import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:4344', gallery='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color';
const browser=await chromium.launch({headless:true}), results=[];
try {
 for(const [name,route] of [['chapter',gallery+'/i-rTwWXgw'],['gallery-home',gallery],['all-grid',gallery+'/all']]){
  const context=await browser.newContext({viewport:{width:1350,height:1100}}),views=[],errors=[];
  await context.route('**/*',async interceptor=>{
   const request=interceptor.request(),url=new URL(request.url());
   if(url.pathname==='/__k4img/view'){
    views.push(JSON.parse(request.postData()));
    return interceptor.fulfill({status:200,contentType:'application/json',body:'{"state":"ready"}'});
   }
   if(url.origin!==origin||request.method()!=='GET'||/^\/(__k4|_state|edge-event|\.netlify\/functions)/.test(url.pathname))return interceptor.fulfill({status:204,body:''});
   if(request.isNavigationRequest()) {
    const response=await interceptor.fetch();let html=await response.text();
    // Isolate the real chapter island. GalleryInfo has a previously recorded
    // keyword-link hydration mismatch unrelated to this enrollment hook.
    html=html.replace(/<astro-island\b[^>]*>[\s\S]*?<\/astro-island>/g,chunk=>/component-url="[^"]*Chapter(?:Gallery|-)/.test(chunk.match(/^<astro-island\b[^>]*>/)?.[0]||'')?chunk:chunk.replace(/^<astro-island/,'<div').replace(/<\/astro-island>$/,'</div>'));
    return interceptor.fulfill({response,body:html});
   }
   if(url.pathname.startsWith('/img/'))return interceptor.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="gray"/></svg>'});
   return interceptor.continue();
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  const response=await page.goto(origin+route,{waitUntil:'load'});assert.equal(response.status(),200);
  if(name==='chapter'){
   await page.waitForTimeout(600);
   const photo=page.locator('img.chapter-image-mobile:visible').first();await photo.waitFor({state:'visible'});await photo.evaluate(image=>image.scrollIntoView({block:'center',behavior:'instant'}));
   await page.waitForFunction(()=>document.querySelector('img.chapter-image-mobile')?.naturalWidth>0);
   for(let attempt=0;attempt<50&&!views.length;attempt++)await page.waitForTimeout(100);
   if(views.length!==1) console.log(JSON.stringify({errors,views,details:await photo.evaluate(image=>({src:image.currentSrc,complete:image.complete,naturalWidth:image.naturalWidth,rect:JSON.stringify(image.getBoundingClientRect()),visibility:document.visibilityState,url:location.href}))}));
   assert.equal(views.length,1);assert.equal(views[0].imageId,'i-rTwWXgw');assert.equal(views[0].size,'l');
   await page.locator('[data-next-btn]:visible').first().click();
   await page.waitForFunction(()=>!location.pathname.endsWith('/i-rTwWXgw'));
   await page.waitForFunction(()=>{
    const id=location.pathname.split('/').at(-1);
    return [...document.querySelectorAll('img.chapter-image-mobile')].some(image=>image.currentSrc.includes('/'+id+'/')&&image.complete&&image.naturalWidth>0&&image.getBoundingClientRect().height>0);
   });
   await page.locator('img.chapter-image-mobile:visible').first().evaluate(image=>image.scrollIntoView({block:'center',behavior:'instant'}));
   for(let attempt=0;attempt<50&&views.length<2;attempt++)await page.waitForTimeout(100);
   assert.equal(views.length,2,'a newly mounted next chapter also enrolls');assert.notEqual(views[1].imageId,views[0].imageId);
  }else{await page.waitForTimeout(1400);assert.equal(views.length,0,name);}
  assert.deepEqual(errors,[],name+' hydrates correctly');results.push({name,status:response.status(),enrollments:views.length,errors,passed:true});
  await context.close();
 }
 fs.writeFileSync('docs/image-chapter-acquisition-integration-2026-11-30.json',JSON.stringify({checkedAt:new Date().toISOString(),scope:'Real built chapter island; other islands retain SSR markup without hydration',passed:true,rows:results},null,2)+'\n');console.log(JSON.stringify(results));
}finally{await browser.close();}
