// Verify the actual built shared carousel without hosted crawls or image warming.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import sharp from 'sharp';
const origin='http://127.0.0.1:4344';
const baseline=JSON.parse(fs.readFileSync('docs/image-hybrid-hydration-baseline-2026-11-30.json'));
const portrait=await sharp({create:{width:320,height:450,channels:3,background:'#927b63'}}).jpeg().toBuffer();
const landscape=await sharp({create:{width:600,height:400,channels:3,background:'#927b63'}}).jpeg().toBuffer();
const fixtures={};for(const [name,jpeg] of Object.entries({portrait,landscape}))fixtures[name]={jpeg,webp:await sharp(jpeg).webp({quality:50}).toBuffer()};
const scenarios=[
 {name:'narrative-desktop',path:'/Narrative-Western-Art',width:1350,height:1000,slides:7},
 {name:'narrative-mobile',path:'/Narrative-Western-Art',width:390,height:844,slides:7},
 {name:'same-size-jpeg-fallback',path:'/Narrative-Western-Art',width:1350,height:1000,failure:'webp'},
 {name:'large-last-resort',path:'/Narrative-Western-Art',width:1350,height:1000,failure:'medium'},
 {name:'all-missing-no-loop',path:'/Narrative-Western-Art',width:1350,height:1000,failure:'all'},
 {name:'movie-compact',path:'/One-Image-Movie',width:1350,height:1000,compact:true},
 {name:'shared-keyword-carousel',path:'/Art-of-the-American-West',width:1350,height:1000},
];
const browser=await chromium.launch({headless:true}),results=[];
try{
 for(const scenario of scenarios){
  const context=await browser.newContext({viewport:{width:scenario.width,height:scenario.height}}),errors=[];
  await context.addInitScript(()=>{
   window.__hybridEvents=[];window.__hybridEnrollments=0;
   const nodes=new WeakMap();let nextNode=0;
   for(const type of ['load','error'])document.addEventListener(type,event=>{
    const image=event.target;
    if(image.tagName==='IMG'&&image.closest('.hybrid-book-carousel')){if(!nodes.has(image))nodes.set(image,++nextNode);window.__hybridEvents.push({type,src:image.currentSrc||image.src,node:nodes.get(image)});}
   },true);
  });
  await context.route('**/*',async interceptor=>{
   const request=interceptor.request(),url=new URL(request.url());
   if(url.pathname==='/__k4img/view'){
    throw new Error('A carousel must not enroll an image');
   }
   if(url.origin!==origin||request.method()!=='GET'||/^\/(__k4|_state|edge-event|\.netlify\/functions)/.test(url.pathname))return interceptor.fulfill({status:204,body:''});
   if(request.isNavigationRequest()){
    const response=await interceptor.fetch();let html=await response.text();
    // Keep real SSR markup, hydrate only the shared carousel. Other islands
    // have separately documented preexisting hydration warnings.
    html=html.replace(/<astro-island\b[^>]*>[\s\S]*?<\/astro-island>/g,chunk=>/component-url="[^"]*HybridBookCarousel/.test(chunk.match(/^<astro-island\b[^>]*>/)?.[0]||'')?chunk:chunk.replace(/^<astro-island/,'<div').replace(/<\/astro-island>$/,'</div>'));
    return interceptor.fulfill({response,body:html});
   }
   if(url.pathname.startsWith('/img/')){
    const slot=url.pathname.match(/^\/img\/i-[^/]+\/(s|m|l|xl|src)(?:\/|\.)/)?.[1]||'l';
    const webp=url.pathname.endsWith('.webp');
    const fail=scenario.failure==='all'||scenario.failure==='medium'&&slot==='m'||scenario.failure==='webp'&&slot==='m'&&webp;
    if(fail)return interceptor.fulfill({status:404,body:''});
    const fixture=fixtures[url.pathname.includes('i-7Mzzbvp')?'landscape':'portrait'];
    return interceptor.fulfill({status:200,contentType:webp?'image/webp':'image/jpeg',body:webp?fixture.webp:fixture.jpeg});
   }
   return interceptor.continue();
  });
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  const response=await page.goto(origin+scenario.path,{waitUntil:'load'});assert.equal(response.status(),200);
  const root=page.locator('.hybrid-book-carousel').first();await root.waitFor({state:'visible'});await root.scrollIntoViewIfNeeded();
  await page.mouse.move(0,0);await root.hover(); // Pause autoplay so every tested transition is deliberate.
  const image=root.locator('.hybrid-book-image img');
  if(scenario.failure==='all'){
   await page.waitForTimeout(400);
   const events=await page.evaluate(()=>window.__hybridEvents.filter(e=>e.type==='error'));
   // The documented hydration warning replaces the SSR image once. Check the
   // three-step bound per actual element instead of counting both as a loop.
   const groups=Object.groupBy(events,event=>event.node);assert.ok(Object.keys(groups).length<=2);
   assert.ok(Object.values(groups).some(group=>group.length===3));
   for(const group of Object.values(groups)){
    assert.ok(group.length<=3);assert.match(group[0].src,/\/m\/[^/]+\.webp\?/);
    if(group[1])assert.match(group[1].src,/\/m\/[^/]+\.jpg\?/);
    if(group[2])assert.ok(!/\/m\//.test(group[2].src));
   }
   await page.waitForTimeout(400);assert.equal((await page.evaluate(()=>window.__hybridEvents.filter(e=>e.type==='error'))).length,events.length);
  }else{
   const ids=[];
   for(let index=0;index<(scenario.slides||1);index++){
    await image.evaluate(async image=>{if(!image.complete||!image.naturalWidth)await image.decode();});
    const snapshot=await image.evaluate(image=>({src:image.currentSrc,naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight,fit:getComputedStyle(image).objectFit,height:image.closest('.hybrid-book-spread').getBoundingClientRect().height,fallback:image.dataset.k4FallbackSrc}));
    if(scenario.failure==='webp')assert.match(snapshot.src,/\/m\/[^/]+\.jpg\?/);
    else if(scenario.failure==='medium')assert.ok(!/\/m\//.test(snapshot.src));
    else assert.match(snapshot.src,/\/m\/[^/]+\.webp\?/);
    assert.equal(snapshot.fit,'contain');assert.ok(snapshot.naturalWidth>0);assert.ok(snapshot.naturalHeight>0);
    if(scenario.width>768)assert.equal(snapshot.height,scenario.compact?440:480,'Reduced desktop height; compact override preserved');
    assert.match(snapshot.fallback,/\.(?:jpg|webp)\?/);
    ids.push(snapshot.src.match(/\/(i-[^/]+)\//)?.[1]);
    if(index+1<(scenario.slides||1)){
     const previous=snapshot.src;await root.getByRole('button',{name:'Next work',exact:true}).click();
     await page.waitForFunction(previous=>document.querySelector('.hybrid-book-image img').currentSrc!==previous,previous);
    }
   }
   assert.equal(new Set(ids).size,scenario.slides||1,'Every slide checked');
  }
  const before=baseline.rows.find(row=>row.origin==='http://127.0.0.1:4342'&&row.urlPath===scenario.path);
  const after=baseline.rows.find(row=>row.origin===origin&&row.urlPath===scenario.path);
  assert.equal(before?.status,200);assert.equal(after?.status,200);assert.equal(before.before,after.before,'The existing story markup is unchanged');
  const existingWarnings=errors.filter(error=>/Minified React error #418;/.test(error));
  assert.ok(existingWarnings.length<=before.errors.length,'No increase in the isolated baseline warning');
  assert.equal(errors.length-existingWarnings.length,0,'No new browser errors');
  if(scenario.name==='narrative-desktop')await page.screenshot({path:'tmp/image-migration/hybrid-carousel-desktop.png'});
  results.push({name:scenario.name,width:scenario.width,slides:scenario.slides||1,failure:scenario.failure||null,errors,existingWarnings,passed:true});console.log('PASS '+scenario.name);await context.close();
 }
 fs.writeFileSync('docs/image-hybrid-carousel-local-2026-11-30.json',JSON.stringify({checkedAt:new Date().toISOString(),origin,scope:'Real built carousel, other islands retain SSR markup',hostedFunctionInvocations:0,passed:true,results},null,2)+'\n');
}finally{await browser.close();}
