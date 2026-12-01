import fs from 'node:fs';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import {chromium} from 'playwright';
import {renderGallery} from '../cloudflare-worker/src/expeditions/render.js';
const root=process.cwd(),dist=path.join(root,'tmp/function-static-release/publish/dist'),templates=JSON.parse(fs.readFileSync('tmp/function-budget-remainder/expedition-templates.json')),saved=JSON.parse(fs.readFileSync('src/data/Other/Expeditions/gallerySnapshots.generated.json'));
const slug='echoes-of-the-west-2026',gallery={...saved.galleries[slug],slug,title:templates.galleries[slug].title};let revision='original-revision',htmlLoads=0;
const server=http.createServer((request,response)=>{
 const url=new URL(request.url,'http://localhost');
 if(url.pathname==='/Other/Expeditions/revision.json'){response.setHeader('Content-Type','application/json');response.end(JSON.stringify({revision}));return;}
 if(url.pathname==='/Other/Expeditions/'+slug){htmlLoads++;const page=Number(url.searchParams.get('page')||1);response.setHeader('Content-Type','text/html');response.end(renderGallery(templates.galleries[slug],gallery,page,revision));return;}
 if(url.pathname==='/expedition-refresh.v1.js'){response.setHeader('Content-Type','text/javascript');response.end(fs.readFileSync('public/expedition-refresh.v1.js'));return;}
 const target=path.resolve(dist,'.'+url.pathname);if(target.startsWith(dist+path.sep)&&fs.existsSync(target)&&fs.statSync(target).isFile()){
  response.setHeader('Content-Type',target.endsWith('.js')?'text/javascript':target.endsWith('.css')?'text/css':'application/octet-stream');response.end(fs.readFileSync(target));return;
 }
 response.writeHead(204);response.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1350,height:950}}),external=[];
try{
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin)return route.continue();external.push(url.hostname);if(route.request().resourceType()==='image')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#777"/></svg>'});return route.fulfill({status:200,contentType:'application/json',body:'{}'});});
 await page.clock.install();await page.goto(origin+'/Other/Expeditions/'+slug,{waitUntil:'networkidle'});
 await page.locator('[data-lightbox-open]').first().click();await page.locator('dialog[open]').waitFor();
 const first=await page.locator('[data-lightbox-image-id]').textContent();assert.equal(first,'i-'+gallery.images[0].key);
 await page.locator('[data-lightbox-next]').click();assert.equal(await page.locator('[data-lightbox-image-id]').textContent(),'i-'+gallery.images[1].key);
 for(let i=0;i<18;i++)gallery.images.unshift({...gallery.images[0],key:'BrowserNew'+i});revision='changed-revision';
 const before=htmlLoads;await page.clock.fastForward(61_000);await page.waitForTimeout(250);assert.equal(htmlLoads,before,'An open lightbox must not be interrupted by a revision change');
 await Promise.all([page.waitForLoadState('load'),page.locator('.lightbox-close').click()]);
 await page.waitForFunction(()=>document.querySelector('[data-lightbox-open]')?.getAttribute('data-image-id')==='BrowserNew17');
 assert.ok(await page.locator('.page-number').filter({hasText:/^12$/}).count(),'Pagination grows to twelve pages');
 await page.locator('[data-lightbox-open]').first().click();await page.locator('[data-lightbox-order]').click();await page.getByRole('heading',{name:'Expedition Print Options'}).waitFor();
 assert.equal(await page.getByRole('button',{name:/Add to Cart/}).count(),5,'Order options remain available');
 const result={checkedAt:new Date().toISOString(),passed:true,mode:'offline loopback and synthetic new-photo fixtures; not the timed SmugMug upload acceptance test',initialPhotos:247,fixturePhotos:265,lightboxNavigation:true,activeDialogRefreshDeferred:true,openPageUpdatesAfterDialogCloses:true,paginationGrows:true,orderOptions:5,hostedFunctionInvocations:0,externalRequestsFulfilledLocally:external.length};fs.writeFileSync('docs/expedition-refresh-browser-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
