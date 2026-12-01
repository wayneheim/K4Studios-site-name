// Built-artifact and browser checks, plus an explicit small hosted smoke mode.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {parse} from 'parse5';
import {chromium} from 'playwright';
import sharp from 'sharp';
const root=path.resolve('tmp/image-netlify-preview');
const origin=process.env.DOORWAY_TEST_ORIGIN||'http://127.0.0.1:4344';
const baseline=process.argv.includes('--baseline'),hosted=process.argv.includes('--hosted');
assert.ok(hosted?new URL(origin).hostname==='image-r2-test-20261130--k4studios.netlify.app':['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const routes=['/Western-Wall-Art','/cowboy-wall-art','/WWII-Photography','/Western-Fine-Art'];
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function inspect(html){
 const result={title:'',canonical:'',headings:[],cards:[],gridImages:[],schemas:[]};
 const text=node=>(node.childNodes||[]).map(n=>n.value||text(n)).join('');
 function walk(node,inCard=false){
  const a=Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));
  const classes=(a.class||'').split(/\s+/);inCard=inCard||classes.includes('ssr-card');
  if(node.nodeName==='title')result.title=text(node);
  if(node.nodeName==='link'&&a.rel==='canonical')result.canonical=a.href;
  if(/^h[12]$/.test(node.nodeName))result.headings.push(text(node).replace(/\s+/g,' ').trim());
  if(classes.includes('ssr-card'))result.cards.push(a.id??null);
  if(classes.includes('ssr-card-image'))result.gridImages.push({src:a.src,srcset:a.srcset,sizes:a.sizes});
  if(node.nodeName==='script'&&a.type==='application/ld+json')result.schemas.push(JSON.parse(text(node)));
  for(const child of node.childNodes||[])walk(child,inCard);
 }walk(parse(html));return result;
}
const rows=[];
for(const route of routes){
 const start=performance.now(),response=await fetch(origin+route,{redirect:'manual'}),ttfbMs=Math.round(performance.now()-start);
 assert.equal(response.status,200,route);const html=await response.text(),content=inspect(html);
 rows.push({route,status:response.status,ttfbMs,delivery:response.headers.get('x-k4-local-delivery'),cacheStatus:response.headers.get('cache-status'),htmlSha256:hash(html),content});
}
if(baseline){fs.writeFileSync('docs/doorway-delivery-before-2026-11-30.json',JSON.stringify({checkedAt:new Date().toISOString(),origin,rows},null,2)+'\n');console.log('Saved doorway content baseline');process.exit(0);}
const before=JSON.parse(fs.readFileSync('docs/doorway-delivery-before-2026-11-30.json'));
function artworkCandidates(value) {
 return String(value || '').split(',').map(candidate => {
  const [source,...descriptor] = candidate.trim().split(/\s+/), url = new URL(source, 'https://www.k4studios.com');
  if (/\.webp$/i.test(url.pathname)) {
   assert.match(url.pathname, /^\/img\/i-[A-Za-z0-9]+\/(s|m)\//, 'Only S/M artwork candidates change format');
   url.pathname = url.pathname.replace(/\.webp$/i,'.jpg');
  }
  url.searchParams.delete('__k4delivery');
  return [url.href,...descriptor];
 });
}
function schemaContent(value) {
 if(Array.isArray(value)) return value.map(schemaContent);
 if(value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,schemaContent(v)]));
 if(typeof value === 'string' && /^https:\/\/www\.k4studios\.com\/img\/i-/.test(value)) {
  const url=new URL(value);url.pathname=url.pathname.replace(/\.webp$/i,'.jpg');url.searchParams.delete('__k4delivery');return url.href;
 }
 return value;
}
for(const row of rows){
 const old=before.rows.find(r=>r.route===row.route).content;
 for(const key of ['title','canonical','headings','cards'])assert.deepEqual(row.content[key],old[key],row.route+' preserves '+key);
 assert.deepEqual(schemaContent(row.content.schemas),schemaContent(old.schemas),row.route+' preserves schema content and stable JPEG identity');
 for(const schema of row.content.schemas.filter(s=>s['@graph']?.some(g=>g['@type']==='ImageGallery'))) assert.ok(!JSON.stringify(schema).match(/\/l\/[^" ]+\.webp/),'Search schema never invents L WebP URLs');
 assert.deepEqual(row.content.gridImages.map(i=>[artworkCandidates(i.src),artworkCandidates(i.srcset)]),old.gridImages.map(i=>[artworkCandidates(i.src),artworkCandidates(i.srcset)]),row.route+' preserves artwork identities, sizes, semantic names, and responsive descriptors');
 assert.ok(row.content.gridImages.length>0);
 assert.ok(row.content.gridImages.every(i=>i.sizes==='(max-width: 768px) calc((100vw - 72px) / 2), 250px'),'Every doorway grid uses the two-column mobile size hint');
 const staticFile=path.join(root,'dist',row.route,'index.html');assert.ok(fs.existsSync(staticFile),row.route+' has prebuilt HTML');
 assert.equal(row.htmlSha256,hash(fs.readFileSync(staticFile)),row.route+' serves the exact static artifact');
 if(!hosted)assert.equal(row.delivery,'static',row.route+' does not invoke local SSR');
}
const browserResults=[];
if(!hosted){
 const isolation=JSON.parse(fs.readFileSync('docs/doorway-hydration-isolation-2026-11-30.json'));
 const videoHash=hash(fs.readFileSync('src/components/VideoModalCta.jsx'));
 assert.equal(isolation.beforeSourceHash,videoHash,'Only an unchanged, isolated baseline warning may be accepted');
 assert.equal(isolation.currentSourceHash,videoHash);
 assert.equal(isolation.results.find(r=>r.origin==='http://127.0.0.1:4342'&&r.mode==='only-video')?.errors.length,1);
 const ready=JSON.parse(fs.readFileSync('src/data/imageDeliveryReady.json'));
 const browser=await chromium.launch({headless:true});
 const fixtures=new Map();
 try{
  for(const route of routes)for(const [width,dpr] of [[390,2],[1350,2]]){
   console.log('Checking doorway browser: '+route+' '+width+'px');
   const context=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:dpr});
   await context.route('**/*',async interceptor=>{
    const req=interceptor.request(),u=new URL(req.url());
    if(u.origin!==origin||req.method()!=='GET'||/^\/(__k4|_state|edge-event|\.netlify\/functions)/.test(u.pathname)){await interceptor.fulfill({status:204,body:''});return;}
    if(u.pathname.startsWith('/img/')){
     const id=u.pathname.match(/\/(i-[^/]+)\//)?.[1],slot=u.pathname.match(/\/(s|m|l|xl)(?:\/|\.)/)?.[1]||'l';
     const variant=ready.images[id]?.variants[slot]||{width:400,height:300},format=u.pathname.endsWith('.webp')?'webp':'jpeg';
     const key=[variant.width,variant.height,format].join('-');
     if(!fixtures.has(key))fixtures.set(key,await sharp({create:{width:variant.width,height:variant.height,channels:3,background:'#b8aca0'}})[format]().toBuffer());
     await interceptor.fulfill({status:200,contentType:'image/'+format,body:fixtures.get(key)});return;
    }await interceptor.continue();
   });
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin+route,{waitUntil:'load',timeout:60000});
   const firstGrid=page.locator('.ssr-grid:visible').first();await firstGrid.locator('.ssr-card').first().scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>{
    const grid=[...document.querySelectorAll('.ssr-grid')].find(grid=>grid.getBoundingClientRect().width>0);
    const images=[...grid.querySelectorAll('.ssr-card-image')].slice(0,2);
    return images.length>0&&images.every(image=>image.complete&&image.naturalWidth>0);
   });
   const grids=await page.locator('.ssr-grid').evaluateAll(grids=>grids.map(grid=>({columns:getComputedStyle(grid).gridTemplateColumns.split(/\s+/).length,images:[...grid.querySelectorAll('.ssr-card-image')].slice(0,8).map(i=>({src:i.currentSrc||i.src,sizes:i.sizes,width:i.getBoundingClientRect().width,loaded:i.complete&&i.naturalWidth>0}))})));
   const sampled=grids.flatMap(grid=>grid.images).filter(image=>image.loaded&&image.width>0);
   assert.ok(sampled.length>0);
   assert.ok(sampled.every(image=>/\/img\/i-[^/]+\/(s|m)\//.test(image.src)),'Grid images use S/M only');
   if(width===390){
    assert.ok(grids.every(grid=>grid.columns===2),'Mobile grids remain two columns');
    assert.ok(sampled.every(image=>Math.abs((width-72)/2-image.width)<Math.max(12,image.width*.1)),'Mobile hint matches displayed card width');
    // A rotating hero can leave an already-loaded M candidate in browser memory.
    // The old full-width hint selected M throughout; corrected mobile grids
    // should predominantly select S while retaining legitimate M reuse.
    assert.ok(sampled.filter(image=>/\/s\//.test(image.src)).length>=sampled.length/2,'DPR 2 mobile grid samples predominantly select S');
   }
   const proof=isolation.results.find(r=>r.origin===origin&&r.urlPath===route&&r.mode==='without-video');
   const videoProof=isolation.results.find(r=>r.origin===origin&&r.urlPath===route&&r.mode==='only-video');
   assert.equal(proof?.errors.length,0,'Other doorway islands hydrate without errors');
   const existingWarnings=errors.filter(error=>/Minified React error #418;/.test(error));
   assert.ok(existingWarnings.length<=videoProof.errors.length,'No increase in isolated pre-existing video warnings');
   assert.equal(errors.length-existingWarnings.length,0,route+' no new browser errors: '+errors.join('; '));
   browserResults.push({route,width,dpr,gridCount:grids.length,sampledImages:sampled.length,slots:[...new Set(sampled.map(i=>i.src.match(/\/(s|m)\//)?.[1]))],errors,existingWarnings,passed:true});
   await context.close();
  }
 }finally{await browser.close();}
}
const result={checkedAt:new Date().toISOString(),origin,mode:hosted?'hosted static HTML checks':'loopback artifact and browser checks',hostedPageGets:hosted?rows.length:0,westernWallArtStatic:true,contentPreserved:true,rows:rows.map(({content,...row})=>({...row,artworkCards:content.cards.length,gridImages:content.gridImages.length})),browserResults,passed:true};
fs.writeFileSync('docs/doorway-delivery-'+(hosted?'hosted':'local')+'-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
