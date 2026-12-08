import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const args=process.argv.slice(2),option=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
const origin=option('--origin','http://127.0.0.1:4325'),output=option('--output','tmp/mobile-regression-2026-12-04/localhost-interactions.json');
const htmlOrigin=option('--html-origin',''),documents=new Map();
const root='/Galleries/Painterly-Fine-Art-Photography/Facing-History';
const landings=[root+'/Western-Cowboy-Portraits/Color',root+'/Wild-West/Western-Narratives/Color','/Galleries/Painterly-Fine-Art-Photography/Landscapes/By-Location/West/Gallery',root,root+'/Western-Cowboy-Portraits/Color/all'];
const chapter=root+'/Western-Cowboy-Portraits/Color/i-ncFcHDM';
const show=option('--show-path','/Other/Show/Lore-and-Legacy-Show');
const browser=await chromium.launch(),results=[],scriptFailures=[];
async function pageFor(context,route){
 const page=await context.newPage();
 if(htmlOrigin){
  if(!documents.has(route)){const response=await fetch(htmlOrigin+route);assert.ok(response.ok);documents.set(route,await response.text());}
  await page.route(origin+route,r=>r.fulfill({status:200,contentType:'text/html',body:documents.get(route)}));
 }
 page.on('response',r=>{if(r.status()>=400&&new URL(r.url()).pathname.startsWith('/_astro/'))scriptFailures.push({url:r.url(),status:r.status()});});
 page.on('pageerror',e=>{if(/fetch dynamically|hydrat|not defined|not a function/i.test(e.message)&&!e.message.includes('#418'))scriptFailures.push({route,error:e.message});});
 const response=await page.goto(origin+route,{waitUntil:'domcontentloaded',timeout:60000});assert.equal(response.status(),200,route);
 await page.waitForFunction(()=>[...document.querySelectorAll('astro-island[client="load"]')].every(i=>!i.hasAttribute('ssr')),{},{timeout:20000});
 return page;
}
async function decode(image){
 await image.waitFor({state:'visible',timeout:20000});
 await image.evaluate(i=>{i.loading='eager';});
 const until=Date.now()+30000;
 while(Date.now()<until){
  if(await image.evaluate(i=>i.complete&&i.naturalWidth>=32&&i.naturalHeight>=32))return;
  await image.page().waitForTimeout(200);
 }
 throw Error('Artwork did not load: '+await image.getAttribute('src'));
}
try{
 for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:1000},isMobile:mobile,hasTouch:mobile});
  await context.route('**/*',r=>{const u=new URL(r.request().url());if(/^\/(?:__k4|edge-event|_state)/.test(u.pathname))return r.fulfill({status:204,body:''});if(args.includes('--diagnose-without-zstd')&&u.pathname.startsWith('/_astro/'))return r.continue({headers:{...r.request().headers(),'accept-encoding':'gzip, deflate, br'}});return r.continue();});
  for(const route of landings){
   const page=await pageFor(context,route);
   const image=page.locator('img[src*="/img/"]:visible').first();await decode(image);
   assert.ok((await page.locator('body').innerText()).length>500,route+' gallery copy');
   await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth+1,{},{timeout:15000});
   await page.screenshot({path:output.replace(/\.json$/,`-${results.length}.png`)});
   results.push({route,mobile,hydrated:true,heroLoaded:true,copyPresent:true});console.log(JSON.stringify(results.at(-1)));await page.close();
  }
  const page=await pageFor(context,chapter),image=page.locator('img[src*="/img/"]:visible').first();await decode(image);
  if(!htmlOrigin){
   assert.equal(await image.evaluate(i=>getComputedStyle(i).cursor),mobile?'default':'zoom-in','Chapter cursor matches available zoom');
   if(mobile){await image.tap();assert.equal(await image.evaluate(i=>getComputedStyle(i).cursor),'default');}
  }
  const oldUrl=page.url();
  if(mobile){
   const box=await image.boundingBox(),session=await context.newCDPSession(page),y=box.y+Math.min(box.height*.4,220),start=box.x+box.width*.8,end=box.x+box.width*.2;
   await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y}]});
   for(let i=1;i<=6;i++)await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start+(end-start)*i/6,y}]});
   await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }else await page.locator('[aria-label="Next Chapter"]:visible,[data-next-btn]:visible').first().click();
  await page.waitForURL(url=>url.href!==oldUrl,{timeout:20000});await decode(page.locator('img[src*="/img/"]:visible').first());
  results.push({route:chapter,mobile,hydrated:true,navigation:mobile?'real touch swipe advanced chapter':'Next advanced chapter',nextUrl:page.url()});console.log(JSON.stringify(results.at(-1)));
  await page.locator('[data-grid-btn]:visible').first().click();
  const gridCard=page.locator('div.cursor-pointer.rounded-xl').filter({has:page.locator('img[src*="/img/"]:visible')}).first();
  await gridCard.waitFor({timeout:20000});await decode(gridCard.locator('img').first());
  const gridImageId=await gridCard.locator('img').first().getAttribute('src');
  await gridCard.click();await page.locator('.chapter-image-mobile').waitFor({timeout:20000});await decode(page.locator('.chapter-image-mobile'));
  results.push({route:chapter,mobile,gridOpened:true,gridImageLoaded:true,gridCardOpenedChapter:true,gridImageId});console.log(JSON.stringify(results.at(-1)));await page.close();
  const picture=await pageFor(context,show);
  await picture.getByRole('button',{name:'Begin Story',exact:true}).waitFor({timeout:20000});
  assert.ok(!(await picture.locator('body').innerText()).includes('Loading slideshow'),'Picture Show left loading state');
  await picture.getByRole('button',{name:'Begin Story',exact:true}).click();
  const slide=picture.locator('img[draggable="false"]').filter({visible:true}).first();await slide.waitFor({timeout:20000});
  await picture.waitForFunction(()=>[...document.querySelectorAll('img[draggable="false"]')].some(i=>i.offsetHeight>0&&i.complete&&i.naturalWidth>32),{},{timeout:30000});
  const playAudio=picture.locator('button[title="Play audio"]');if(await playAudio.count())await playAudio.first().click();
  await picture.waitForFunction(()=>[...document.querySelectorAll('audio')].some(a=>!a.paused&&a.currentTime>.2),{},{timeout:20000});
  const audio=await picture.locator('audio').evaluateAll(items=>items.filter(a=>!a.paused).map(a=>({src:a.currentSrc,time:a.currentTime,paused:a.paused})));
  results.push({route:show,mobile,hydrated:true,loadingCleared:true,slideImageLoaded:true,narrationPlaying:audio});console.log(JSON.stringify(results.at(-1)));await picture.close();await context.close();
 }
 assert.deepEqual(scriptFailures,[],'All imported JavaScript must load');
 const report={checkedAt:new Date().toISOString(),origin,htmlOrigin,diagnosticEncodingOverride:args.includes('--diagnose-without-zstd'),passed:true,scriptFailures,results};fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
}catch(error){fs.writeFileSync(output,JSON.stringify({checkedAt:new Date().toISOString(),origin,passed:false,error:error.message,scriptFailures,results},null,2)+'\n');throw error;}finally{await browser.close();}
