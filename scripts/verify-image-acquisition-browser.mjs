import fs from 'node:fs';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const output = await build({entryPoints:['src/utils/imageAcquisition.js'],bundle:true,write:false,format:'iife',globalName:'Acquisition',define:{'import.meta.env':'{}'}});
const script = output.outputFiles[0].text;
const browser = await chromium.launch({headless:true});
const evidence = [];
try {
  for (const scenario of ['visible','visible-webp','offscreen','unloaded','grid','slideshow','preload','small','hidden','cleanup']) {
    const page = await browser.newPage({viewport:{width:1000,height:800}});
    const requests = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/__k4img/view') { requests.push(JSON.parse(route.request().postData())); return route.fulfill({status:202,contentType:'application/json',body:'{"state":"queued"}'}); }
      if (url.pathname.startsWith('/img/')) return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="green"/></svg>'});
      return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html><body><div id="spacer"></div><img id="photo" width="600" height="400"><script></script></body></html>'});
    });
    await page.goto('http://acquisition.test/Galleries/Example/i-test');
    await page.addScriptTag({content:script});
    await page.evaluate(async scenario => {
      const image = document.getElementById('photo');
      if (scenario === 'offscreen') document.getElementById('spacer').style.height = '2000px';
      if (scenario === 'hidden') Object.defineProperty(document,'visibilityState',{get:()=> 'hidden'});
      const src = '/img/i-test/' + (scenario === 'small' ? 'm/' : '') + (scenario==='visible-webp'?'test.webp':'test.jpg');
      if (scenario !== 'unloaded') { image.src = src; await image.decode(); }
      if (scenario === 'preload') { const preload = new Image(); preload.src = src; return; }
      const stop = Acquisition.observeChapterAcquisition(image, {
        imageId:'i-test',gallery:'/Galleries/Example',pathname:location.pathname,mode:scenario === 'grid' ? 'grid' : 'flip',
        entered:true,slideshow:scenario === 'slideshow',
      }, {enabled:true,delay:200});
      if (scenario === 'cleanup') stop();
    },scenario);
    await page.waitForTimeout(500);
    assert.equal(requests.length, scenario.startsWith('visible') ? 1 : 0, scenario);
    if (scenario.startsWith('visible')) {
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForTimeout(350); assert.equal(requests.length,1,'deduplicated');
    }
    evidence.push({scenario,enrollments:requests.length,passed:true});
    await page.close();
  }
  fs.writeFileSync('docs/image-acquisition-browser-2026-11-30.json',JSON.stringify({checkedAt:new Date().toISOString(),passed:true,rows:evidence},null,2)+'\n');
  console.log(JSON.stringify({passed:true,scenarios:evidence.length}));
} finally {await browser.close();}
