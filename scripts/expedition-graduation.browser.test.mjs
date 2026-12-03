// Uses the existing local Astro server and real public photographs. No gallery
// writes, remote mutations, orders, or publishing occur during this check.
// The graduation fixture exists only in intercepted browser responses.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import fs from 'node:fs/promises';

const base='http://127.0.0.1:4321';
const href='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West';
const slugs=['echoes-of-the-west-2026','fiddlers-green-2026','obv-wild-west-2026'];
const fixturePath='/expedition-graduations/fiddlers-green-2026.json';
async function graduationFixture(route) {
  const response=await route.fetch();
  const list=await response.json();
  list.graduated={...list.graduated,'i-rNqXgFQ':'2026-12-01'};
  return route.fulfill({response,json:list});
}
test('all three Expeditions use their own lists; Fiddlers Image 110 redirects while the first and other images still preview and order', {timeout:120000}, async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1365,height:1000}});
    const reads=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==base && !url.hostname.endsWith('.smugmug.com'))return route.abort();
      if(url.pathname.startsWith('/expedition-graduations/'))reads.push(url.pathname);
      if(url.pathname===fixturePath)return graduationFixture(route);
      if(url.pathname.startsWith('/.netlify/functions/'))throw new Error('Graduation must not call a Netlify function: '+url.pathname);
      if(!['GET','HEAD'].includes(request.method()))return route.fulfill({json:{ok:true}});
      if(url.origin===base && url.pathname===href)return route.fulfill({contentType:'text/html',body:'<h1>Wild West collections</h1>'});
      return route.continue();
    });
    for(const slug of slugs) {
      await page.goto(`${base}/Other/Expeditions/${slug}`);
      await page.locator('.image-grid[data-release-status="ready"]').waitFor();
      assert.equal(await page.locator('.image-grid').getAttribute('data-expedition-slug'),slug);
      assert.equal(await page.locator('.expedition-released-badge').count(),slug==='fiddlers-green-2026'?1:0);
      assert.equal(await page.locator('[data-lightbox-open]:disabled').count(),0);
      const photograph=page.locator('.image-grid .expedition-photo').first();
      await photograph.scrollIntoViewIfNeeded();
      await photograph.evaluate(img=>img.decode());
      assert.ok(await photograph.evaluate(img=>img.naturalWidth>0));
    }
    await page.goto(`${base}/Other/Expeditions/fiddlers-green-2026`);
    await page.locator('.image-grid[data-release-status="ready"]').waitFor();
    const released=page.locator('a.image-button[data-image-id="rNqXgFQ"]');
    assert.equal(await page.locator('.image-card').nth(3).locator('a').getAttribute('data-image-id'),'rNqXgFQ');
    assert.equal(await page.locator('.image-card').first().locator('[data-lightbox-open]').getAttribute('data-image-id'),'WkSzw97');
    assert.equal(await page.locator('.image-card').first().locator('.expedition-released-badge').count(),0);
    assert.equal(await page.locator('.image-card').last().locator('.expedition-released-badge').count(),0);
    assert.equal(await released.getAttribute('href'),href);
    assert.equal(await released.locator('[data-lightbox-open]').count(),0);
    await released.hover();
    const overlay=released.locator('.expedition-released-overlay');
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.expedition-released-overlay')).opacity==='1');
    assert.match(await overlay.innerText(),/This image has been released as part of the named collections/);
    assert.match(await overlay.innerText(),/Click here to explore\nthe collections\./);
    assert.match(await released.locator('.expedition-photo').evaluate(img=>getComputedStyle(img).filter),/grayscale/);
    await released.locator('.expedition-photo').evaluate(img=>img.decode());
    await fs.mkdir('tmp',{recursive:true});
    await page.screenshot({path:'tmp/expedition-graduation-desktop.png'});

    const regular=page.locator('[data-lightbox-open]').first();
    const regularId=await regular.getAttribute('data-image-id');
    await regular.click();
    await page.locator('[data-lightbox][open]').waitFor();
    assert.equal(await page.locator('[data-lightbox-image-id]').innerText(),'i-'+regularId);
    await page.locator('[data-lightbox-image]').evaluate(img=>img.decode());
    // First/last photographs remain regular; navigation skips only Image 110.
    await page.getByRole('button',{name:'View previous photograph'}).click();
    assert.notEqual(await page.locator('[data-lightbox-image-id]').innerText(),'i-rNqXgFQ');
    await page.getByRole('button',{name:'View next photograph'}).click();
    assert.equal(await page.locator('[data-lightbox-image-id]').innerText(),'i-'+regularId);
    for(let step=0;step<3;step++)await page.getByRole('button',{name:'View next photograph'}).click();
    assert.equal(await page.locator('[data-lightbox-image-id]').innerText(),'i-FGQXghv');
    await page.getByRole('button',{name:'View previous photograph'}).click();
    assert.equal(await page.locator('[data-lightbox-image-id]').innerText(),'i-5fGf75D');
    await page.getByRole('button',{name:/Order Prints/}).click();
    await page.getByRole('heading',{name:'Expedition Print Options'}).waitFor();
    assert.ok(await page.getByRole('button',{name:'Add to Cart',exact:true}).count()>0);
    assert.equal(await page.locator('[data-lightbox][open]').count(),0);
    await page.getByRole('button',{name:'Close print options'}).click();
    await released.click();
    await page.waitForURL(base+href);
    assert.equal(new URL(page.url()).pathname,href);

    const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await mobile.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===base && url.pathname===fixturePath)return graduationFixture(route);
      return url.origin===base || url.hostname.endsWith('.smugmug.com') ? route.continue() : route.abort();
    });
    await mobile.goto(`${base}/Other/Expeditions/fiddlers-green-2026`);
    await mobile.locator('.image-grid[data-release-status="ready"]').waitFor();
    const card=mobile.locator('.image-card').filter({has:mobile.locator('a[data-image-id="rNqXgFQ"]')});
    await card.scrollIntoViewIfNeeded();
    await card.locator('.expedition-photo').evaluate(img=>img.decode());
    assert.equal(await card.locator('.expedition-released-overlay').evaluate(node=>getComputedStyle(node).opacity),'1');
    assert.equal(await card.locator('a').getAttribute('href'),href);
    await mobile.screenshot({path:'tmp/expedition-graduation-mobile.png'});
    assert.ok(slugs.every(slug=>reads.includes(`/expedition-graduations/${slug}.json`)));
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});
