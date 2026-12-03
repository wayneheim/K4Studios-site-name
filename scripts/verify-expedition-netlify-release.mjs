import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const origin=process.argv[2]||'http://release-check.test',local=origin==='http://release-check.test';
const registry=JSON.parse(fs.readFileSync('src/data/Other/Expeditions/registry.json'));
const browser=await chromium.launch({headless:true});
const rows=[];
try{
  const page=await browser.newPage({viewport:{width:1365,height:1000}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(!['GET','HEAD'].includes(request.method()))return route.abort();
    if(url.origin!==origin){
      if(url.hostname.endsWith('.smugmug.com'))return route.continue();
      if(url.pathname==='/config')return route.fulfill({json:{}});
      return route.abort();
    }
    if(!local)return route.continue();
    let relative=decodeURIComponent(url.pathname).replace(/^\//,'');
    if(!path.extname(relative))relative+='/index.html';
    const saved=path.resolve('tmp/netlify-expedition-release/pages',relative),built=path.resolve('dist',relative);
    const filename=fs.existsSync(saved)?saved:built;
    assert.ok(filename.startsWith(path.resolve('dist')+path.sep)||filename.startsWith(path.resolve('tmp/netlify-expedition-release/pages')+path.sep));
    if(!fs.existsSync(filename))return route.fulfill({status:404,body:'Missing release file'});
    const type={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.html':'text/html','.woff2':'font/woff2'}[path.extname(filename)]||'application/octet-stream';
    return route.fulfill({contentType:type,body:fs.readFileSync(filename)});
  });
  for(const entry of registry){
    await page.goto(origin+'/Other/Expeditions/'+entry.slug);
    await page.locator('.image-grid[data-release-status="ready"]').waitFor({timeout:30000});
    const image=page.locator('.image-grid .expedition-photo').first();await image.scrollIntoViewIfNeeded();await image.evaluate(img=>img.decode());
    assert.ok(await image.evaluate(img=>img.naturalWidth>0));
    assert.ok((await image.getAttribute('src')).startsWith('https://photos.smugmug.com/'));
    assert.equal(await page.locator('.image-card').first().locator('.expedition-watermark').count(),1);
    const released=page.locator('.image-card[data-released="true"]');
    if(entry.slug==='obv-wild-west-2026'){
      const link=page.locator('a.image-button[data-image-id="gcx5g9X"]');
      assert.equal(await link.count(),1);assert.equal(await link.getAttribute('href'),entry.graduationHref);
      await link.hover();assert.match(await link.locator('.expedition-released-overlay').innerText(),/Click here to explore\nthe collections\./);
    }else assert.equal(await released.count(),0);
    const count=await released.count();
    await page.locator('[data-lightbox-open]').first().click();await page.locator('[data-lightbox][open]').waitFor();
    await page.locator('[data-lightbox-image]').evaluate(img=>img.decode());
    assert.equal(await page.locator('.lightbox-photo .expedition-watermark').count(),1);
    await page.getByRole('button',{name:/Order Prints/}).click();
    await page.getByRole('heading',{name:'Expedition Print Options'}).waitFor();
    await page.getByRole('button',{name:'Close print options'}).click();
    rows.push({slug:entry.slug,realGridPhoto:true,realLightboxPhoto:true,watermark:true,released:count,orderingOpened:true});
  }
  assert.deepEqual(errors,[]);
  fs.writeFileSync('tmp/expedition-netlify-'+(local?'preflight':'hosted')+'.json',JSON.stringify({origin,passed:true,rows,errors},null,2)+'\n');
  console.log(JSON.stringify({origin,passed:true,rows}));
}finally{await browser.close();}
