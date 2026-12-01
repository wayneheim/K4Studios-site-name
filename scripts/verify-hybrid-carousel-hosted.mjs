import fs from 'node:fs';
import assert from 'node:assert/strict';
import {parse} from 'parse5';
import {chromium} from 'playwright';
const origin='https://image-r2-test-20261130--k4studios.netlify.app',route='/Narrative-Western-Art';
const html=fs.readFileSync('tmp/image-netlify-preview/dist/Narrative-Western-Art/index.html','utf8');
const ids=new Set();
function collect(value){if(!value||typeof value!=='object')return;if(Array.isArray(value.id)&&/^i-[A-Za-z0-9]+$/.test(value.id[1]))ids.add(value.id[1]);for(const child of Object.values(value))collect(child);}
function walk(node){const a=Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));if(node.nodeName==='astro-island'&&a['component-url']?.includes('HybridBookCarousel'))collect(JSON.parse(a.props).slides);for(const child of node.childNodes||[])walk(child);}walk(parse(html));assert.equal(ids.size,7);
const browser=await chromium.launch({headless:true}),results=[];
try{
 const context=await browser.newContext({viewport:{width:1350,height:1000}}),responses=new Map();
 await context.route('**/*',async interceptor=>{
  const req=interceptor.request(),url=new URL(req.url());
  if(url.origin!==origin||req.method()!=='GET'||/^\/(__k4|_state|edge-event|\.netlify\/functions)/.test(url.pathname))return interceptor.fulfill({status:204,body:''});
  if(url.pathname.startsWith('/img/')){
   const id=url.pathname.match(/^\/img\/(i-[^/]+)\//)?.[1];
   if(!(ids.has(id)&&/\/m\//.test(url.pathname)))return interceptor.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"/>'});
  }
  return interceptor.continue();
 });
 const page=await context.newPage();page.on('response',response=>{if(response.url().startsWith(origin+'/img/'))responses.set(response.url(),response);});
 const response=await page.goto(origin+route,{waitUntil:'load'});assert.equal(response.status(),200);
 const root=page.locator('.hybrid-book-carousel').first(),image=root.locator('.hybrid-book-image img');await root.waitFor({state:'visible'});await root.hover();
 for(let index=0;index<7;index++){
  await image.evaluate(async image=>{if(!image.complete||!image.naturalWidth)await image.decode();});
  const details=await image.evaluate(image=>({src:image.currentSrc,width:image.naturalWidth,height:image.naturalHeight,frameHeight:image.closest('.hybrid-book-spread').getBoundingClientRect().height,fit:getComputedStyle(image).objectFit}));
  assert.match(details.src,/\/m\/[^/]+\.webp\?/);assert.equal(details.frameHeight,480);assert.equal(details.fit,'contain');
  const served=responses.get(details.src);assert.ok(served);assert.equal(served.status(),200);const headers=await served.allHeaders();assert.equal(headers['content-type'],'image/webp');assert.equal(headers['x-k4-image-source'],'r2');
  results.push({...details,status:200,contentType:headers['content-type'],source:'r2'});
  if(index===4){await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.hybrid-book-image')).opacity)>.98);await root.screenshot({path:'tmp/image-migration/hybrid-carousel-real-portrait.png'});}
  if(index<6){await root.getByRole('button',{name:'Next work',exact:true}).click();await page.waitForFunction(previous=>document.querySelector('.hybrid-book-image img').currentSrc!==previous,details.src);}
 }
 assert.equal(new Set(results.map(row=>row.src)).size,7);await context.close();
 fs.writeFileSync('docs/image-hybrid-carousel-hosted-2026-11-30.json',JSON.stringify({checkedAt:new Date().toISOString(),origin,passed:true,results},null,2)+'\n');
 console.log(JSON.stringify({passed:true,slides:7,format:'M WebP from R2',desktopHeight:480}));
}finally{await browser.close();}
