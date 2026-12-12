import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const origin=process.env.THEME_PREVIEW_ORIGIN||'http://localhost:8888';
assert.ok(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin),'Local preview only');
const packet=JSON.parse(fs.readFileSync(new URL('./fixtures/theme-rollout-2026-12-11.json',import.meta.url)));
const selected=process.env.THEME_PREVIEW_EXCLUDE_PENDING==='1'
  ? packet.filter(g=>!['Cowboy Portraits Color','Cowboy Portraits B/W'].includes(g.name)) : packet;
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000}});
// Bulk interaction checks avoid downloading thousands of photographs. A separate
// final pass below loads photographs and saves screenshots with images enabled.
await context.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());
  if(['image','font','media'].includes(request.resourceType())||url.origin!==origin) return route.abort();
  return route.continue();
});
const page=await context.newPage();
page.setDefaultTimeout(20000);
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
const report={origin,checkedAt:new Date().toISOString(),galleries:[],photographs:[],errors};
const cards=()=>page.locator('#collection-grid > .ssr-card').evaluateAll(nodes=>nodes.map(n=>({id:n.id,group:n.dataset.editionGroup,orientation:n.dataset.orientation,title:n.dataset.title})));
const visibleIds=async()=> (await cards()).map(c=>c.id);
const sortWithinEditions=(ids,original)=>['limited','open'].flatMap(group=>ids.filter(id=>original.find(c=>c.id===id)?.group===group));
const normalize=value=>String(value).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
try {
  for(const gallery of selected) {
    const response=await page.goto(origin+gallery.galleryPath+'/all',{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200,gallery.name);
    await page.waitForFunction(()=>Boolean(document.querySelector('#collection-grid a[href*="browse="]')));
    const original=await cards();
    assert.equal(original.length,gallery.count,gallery.name);
    const buttons=page.locator('.catalog-theme-cells button');
    assert.deepEqual(await buttons.locator('.catalog-theme-name').allTextContents(),[...gallery.themes.map(t=>t.name),"Wayne's Favorites"],gallery.name);
    const row={name:gallery.name,path:gallery.galleryPath,count:original.length,themes:[],favoritesLast:true};
    for(const theme of gallery.themes) {
      const button=page.locator(`[data-theme-filter="${theme.slug}"]`);
      assert.equal(await button.locator('.catalog-theme-count').textContent(),String(theme.count));
      assert.equal(await page.locator('#'+await button.getAttribute('aria-describedby')).textContent(),theme.description);
      await button.click();
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      assert.deepEqual(await visibleIds(),sortWithinEditions(theme.members,original),theme.name);
      row.themes.push({name:theme.name,count:theme.count,exactMembership:true,chapterOrderWithinEditions:true});
    }
    const clear=page.locator('[data-theme-clear]');
    if(gallery.themes.length) {
      const theme=gallery.themes[0];
      await page.locator(`[data-theme-filter="${theme.slug}"]`).click();
      // An active first theme may toggle off when it was also the last theme.
      if(await page.locator(`[data-theme-filter="${theme.slug}"]`).getAttribute('aria-pressed')!=='true') await page.locator(`[data-theme-filter="${theme.slug}"]`).click();
      const title=(await cards())[0].title;
      await page.locator('input[name="q"]').fill(title);
      await page.locator('[data-title-search-form]').evaluate(form=>form.requestSubmit());
      const expected=sortWithinEditions(theme.members,original).filter(id=>normalize(original.find(c=>c.id===id).title).includes(normalize(title)));
      assert.deepEqual(await visibleIds(),expected);
      assert.equal(await page.locator(`[data-theme-filter="${theme.slug}"]`).getAttribute('aria-pressed'),'true');
      await page.locator('[data-title-search-clear]').click();
      await page.locator('[data-orientation-filter="vertical"]').click();
      assert.deepEqual(await visibleIds(),sortWithinEditions(theme.members,original).filter(id=>original.find(c=>c.id===id).orientation==='horizontal'));
      await clear.click();
      await page.locator(`[data-theme-filter="${theme.slug}"]`).click();
      row.searchInTheme=true;row.orientationInTheme=true;
    }
    const picks=page.locator('[data-wayne-picks-filter]');
    await picks.click();
    assert.equal(await page.locator('[data-theme-filter][aria-pressed="true"]').count(),0);
    const {galleryData}=await import(pathToFileURL(path.resolve(gallery.dataset)));
    const rated=galleryData.filter(i=>i.id!=='i-k4studios'&&!['hidden','hide','ghost','non','none',''].includes(String(i.visibility??'show').trim().toLowerCase())&&i.rating===5).map(i=>i.id);
    assert.deepEqual(new Set(await visibleIds()),new Set(rated));
    if(gallery.themes.length) {
      await page.locator(`[data-theme-filter="${gallery.themes[0].slug}"]`).click();
      assert.equal(await picks.getAttribute('aria-pressed'),'false');
    }
    await clear.click();
    assert.equal((await visibleIds()).length,gallery.count);
    row.dynamicRatingFiveFavorites=true;row.mutuallyExclusive=true;row.clearRestoresCount=true;
    await page.goto(origin+gallery.galleryPath,{waitUntil:'domcontentloaded'});
    const featured=await page.locator('[aria-label="Featured themes"]').first().locator('.theme-list-container > a:not([key])').allTextContents();
    // Desktop and mobile widgets repeat the same links, so inspect one widget.
    assert.deepEqual(featured.map(t=>t.trim()),gallery.themes.filter(t=>t.featured).map(t=>t.name),gallery.name+' features');
    const featuredLinks=await page.locator('[aria-label="Featured themes"]').first().locator('.theme-list-container > a').evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href')));
    assert.deepEqual(featuredLinks,gallery.themes.filter(t=>t.featured).map(t=>gallery.galleryPath+'/all?theme='+t.slug+'&view=grid'));
    row.featured=featured;
    report.galleries.push(row);
    console.log(`PASS ${gallery.name}: ${gallery.count} pieces, ${gallery.themes.length} themes`);
  }
  for(const gallery of packet.filter(g=>['Western Narratives B/W','Cowboy Portraits Color','WWII Portraits Black-White'].includes(g.name))) {
    await page.setViewportSize({width:375,height:812});
    await page.goto(origin+gallery.galleryPath+'/all',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>Boolean(document.querySelector('#collection-grid a[href*="browse="]')));
    const overflow=await page.locator('.catalog-theme-cells').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,viewport:innerWidth,page:document.documentElement.scrollWidth}));
    assert.ok(overflow.scroll<=overflow.width+1,JSON.stringify(overflow));
    assert.ok(overflow.page<=overflow.viewport+1,JSON.stringify(overflow));
  }
  report.mobileWidth=375;
  report.retiredQueries=[];
  const retirements=JSON.parse(fs.readFileSync('docs/theme-retirement-inventory-2026-12-11.json'));
  for(const retired of retirements.filter(r=>r.needsApproval)) {
    const gallery=packet.find(g=>g.name===retired.gallery);
    await page.goto(origin+gallery.galleryPath+'/all?theme='+retired.slug,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>Boolean(document.querySelector('#collection-grid a[href*="browse="]')));
    assert.equal((await visibleIds()).length,gallery.count);
    assert.equal(await page.locator('[data-theme-filter][aria-pressed="true"]').count(),0);
    report.retiredQueries.push({gallery:gallery.name,slug:retired.slug,result:'Full gallery; no active theme',count:gallery.count});
  }
  const photoContext=await browser.newContext({viewport:{width:1440,height:1000}});
  const photos=await photoContext.newPage();
  fs.mkdirSync('artifacts/theme-rollout-2026-12-11',{recursive:true});
  for(const gallery of selected.filter(g=>['Landscapes By Theme — Water','WWII Machines (Men & Machines) Color','NA Portraits Color'].includes(g.name))) {
    await photos.goto(origin+gallery.galleryPath+'/all',{waitUntil:'domcontentloaded'});
    const photograph=photos.locator('#collection-grid > .ssr-card img').first();
    await photograph.scrollIntoViewIfNeeded();
    await photograph.evaluate(img=>img.loading='eager');
    await photograph.evaluate(img=>img.decode());
    const size=await photograph.evaluate(img=>({width:img.naturalWidth,height:img.naturalHeight,source:img.currentSrc}));
    assert.ok(size.width>0&&size.height>0,gallery.name+' photograph');
    const screenshot='artifacts/theme-rollout-2026-12-11/'+gallery.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.png';
    await photograph.screenshot({path:screenshot});
    report.photographs.push({gallery:gallery.name,...size,screenshot});
  }
  await photoContext.close();
  assert.equal(errors.length,0,'Browser page errors: '+errors.join('; '));
  report.passed=true;
} catch(error) {report.passed=false;report.failure=error.stack;console.error(error);process.exitCode=1;}
finally {
  await context.close();
  fs.writeFileSync('docs/theme-rollout-local-verification-2026-12-11.json',JSON.stringify(report,null,2)+'\n');
  await browser.close();
}
