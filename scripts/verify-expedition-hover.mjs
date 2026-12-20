// Check saved Expedition pages before publication, or ordinary public URLs after.
// Real photographs load; writes, analytics and checkout requests are blocked.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

// Use the canonical origin for intercepted HTML, matching the published assets'
// CORS policy. Without an argument, no public page HTML is requested.
const origin=process.argv[2]||'https://www.k4studios.com';
const local=!process.argv[2];
const prepared=JSON.parse(fs.readFileSync('tmp/netlify-expedition-release/prepared.json'));
const routes=prepared.objects.filter(object=>object.type.startsWith('text/html')&&object.key!=='Other/Expeditions/index.html');
const browser=await chromium.launch({headless:true});
const rows=[];
try {
  const page=await browser.newPage({viewport:{width:1365,height:1000}});
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(!['GET','HEAD'].includes(request.method()))return route.abort();
    if(url.origin===origin) {
      if(!local)return route.continue();
      const relative=decodeURIComponent(url.pathname).replace(/^\//,'');
      const key=relative.endsWith('.html')?relative:relative+'/index.html';
      const object=prepared.objects.find(object=>object.key===key);
      if(object)return route.fulfill({contentType:object.type,body:object.body});
      // These are physical JSON files in the published build (Astro generates
      // them from source), so use the current public files during preflight.
      if(relative.startsWith('expedition-graduations/'))return route.continue();
      // Keep the revision checker on the prepared revision during preflight.
      if(relative==='Other/Expeditions/revision.json')return route.fulfill({json:prepared.next});
      const file=path.resolve('public',relative);
      assert.ok(file.startsWith(path.resolve('public')+path.sep));
      if(fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({
        body:fs.readFileSync(file),contentType:relative.endsWith('.json')?'application/json':relative.endsWith('.js')?'text/javascript':'image/png',
      });
      return route.fulfill({status:404,body:'Missing preflight file'});
    }
    if(url.hostname.endsWith('.smugmug.com')||/^[a-f0-9]{24}--k4studios\.netlify\.app$/.test(url.hostname))return route.continue();
    if(url.pathname==='/config')return route.fulfill({json:{}});
    return route.abort();
  });
  for(const object of routes) {
    const route='/'+object.key.replace(/\/index\.html$/,'');
    await page.goto(origin+route,{waitUntil:'domcontentloaded'});
    await page.locator('.image-grid[data-release-status="ready"]').waitFor();
    const card=page.locator('.image-card').first();
    assert.equal(await page.locator('.image-button .image-meta').count(),0,'IDs must be outside image controls: '+route);
    const meta=card.locator('.image-meta'),photo=card.locator('.expedition-photo');
    await meta.scrollIntoViewIfNeeded();
    await photo.evaluate(image=>image.decode());
    assert.ok(await photo.evaluate(image=>image.naturalWidth>0),'Real photograph must load');
    await meta.hover();
    await page.waitForTimeout(750);
    assert.equal(await card.evaluate(node=>node.classList.contains('is-expanded')),false,'Metadata hover expanded image: '+route);
    await card.locator('.image-frame').hover();
    await page.waitForFunction(()=>document.querySelector('.image-card').classList.contains('is-expanded'));
    // Finish the frame animation before moving to its caption.
    await page.waitForTimeout(800);
    await meta.hover();
    await page.waitForTimeout(1600);
    assert.equal(await card.evaluate(node=>node.classList.contains('is-expanded')),false,'Metadata must end image preview: '+route);
    for(const selector of ['.preview-label','.image-id']) {
      const text=card.locator(selector);
      await text.hover();
      await page.waitForTimeout(650);
      // A native triple click selects the caption line. Locator clicks wait
      // for a stable position while crop animations or fonts finish loading.
      await text.click({clickCount:3});
      const selected=(await page.evaluate(()=>window.getSelection().toString())).trim();
      if(!selected)await page.screenshot({path:'tmp/expedition-hover/selection-failure.png'});
      assert.ok(selected.includes((await text.innerText()).trim()),'Text must be selectable: '+selector+' '+route);
      assert.equal(await page.locator('[data-lightbox][open]').count(),0,'Selecting IDs opened a lightbox');
      assert.equal(await card.evaluate(node=>node.classList.contains('is-expanded')),false,'Selecting IDs expanded image');
      await page.evaluate(()=>window.getSelection().removeAllRanges());
    }
    // Also exercise the released-photo overlay on each page that has one.
    const released=page.locator('.image-card[data-released="true"]');
    for(let index=0;index<Math.min(1,await released.count());index++) {
      const item=released.nth(index);
      await item.locator('.image-meta').hover();
      await page.waitForTimeout(750);
      assert.equal(await item.evaluate(node=>node.classList.contains('is-expanded')),false);
      assert.equal(await item.locator('.expedition-released-overlay').evaluate(node=>getComputedStyle(node).opacity),'0');
    }
    rows.push({route,realPhotoLoaded:true,imageHoverExpands:true,metadataHoverDoesNotExpand:true,numberAndIdSelectable:true,released:await released.count()});
    console.log('PASS '+route);
  }
  const receipt={checkedAt:new Date().toISOString(),origin,passed:true,pages:rows.length,rows};
  fs.mkdirSync('tmp/expedition-hover',{recursive:true});
  fs.writeFileSync('tmp/expedition-hover/'+(local?'preflight':'public')+'.json',JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify({passed:true,pages:rows.length}));
} finally {await browser.close();}
