// The existing local dev server supplies the UI; all API requests are mocked.
// This check cannot import real images or write gallery/tracking files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

test('importer loads current records, reviews new images, and refreshes duplicates after a tracked import', {timeout:90000}, async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    const origin='http://127.0.0.1:4321';
    const source='src/data/Other/Photo-Shoots/South-Dakota/Fiddlers-Green-26-Expedition.mjs';
    const destination='src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Native-Americans/NA-Black-White.mjs';
    const ghost={id:'i-k4studios',sortOrder:0};
    const existing={id:'i-Old001',title:'Human edited title',story:'Human edited story',sortOrder:1};
    const fresh={id:'i-New001',title:'Untitled',srcX2:'https://example.invalid/photo-X2.jpg',first_seen:'2026-11-25',sortOrder:2};
    let saved=[ghost,existing];
    const reads=[],writes=[],dialogs=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('dialog',async dialog=>{dialogs.push(dialog.message());await dialog.accept();});
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname.startsWith('/.netlify/functions/')) {
        assert.equal(url.pathname,'/.netlify/functions/importGalleryItems');
        if(request.method()==='GET') {
          const dataset=url.searchParams.get('path');
          reads.push(dataset);
          return route.fulfill({json:{galleryData:dataset===destination?saved:[ghost,existing,fresh]}});
        }
        assert.equal(request.method(),'POST');
        const body=request.postDataJSON();
        writes.push(body);
        saved=[...saved,...body.selectedItems];
        return route.fulfill({json:{ok:true,imported:body.selectedItems.length,galleryData:saved,graduation:{path:source.replace('.mjs','.graduated.json'),added:1,total:1}}});
      }
      return route.continue();
    });
    await page.goto(`${origin}/admin/GalleryImporter?to=${encodeURIComponent(destination)}`);
    await page.locator('astro-island[component-url*="GalleryImporter"]:not([ssr])').waitFor();
    await page.getByLabel('Source gallery to import from').selectOption('/'+source);
    await page.waitForFunction(()=>document.querySelector('div[title="i-New001"]'));
    const oldCard=page.locator('div[title^="i-Old001"]');
    assert.match(await oldCard.innerText(),/In gallery/);
    await page.getByRole('button',{name:'Select All (new only)',exact:true}).click();
    assert.equal(await page.locator('input[type="checkbox"]:checked').count(),1);
    await page.getByRole('button',{name:'Import Selected',exact:true}).click();
    await page.getByRole('heading',{name:/Metadata Review Required/}).waitFor();
    await page.getByRole('button',{name:/Skip.*Import As-Is/}).click();
    await page.waitForFunction(()=>document.querySelector('div[title^="i-New001"]')?.textContent.includes('In gallery'));
    assert.equal(writes.length,1);
    assert.equal(writes[0].fromDatasetPath,source);
    assert.equal(writes[0].toDatasetPath,destination);
    assert.deepEqual(writes[0].selectedItems.map(item=>item.id),[fresh.id]);
    assert.equal(writes[0].selectedItems[0].srcX2,fresh.srcX2);
    assert.equal(writes[0].fullArray,undefined);
    assert.ok(reads.includes(source)&&reads.includes(destination));
    assert.match(dialogs[0],/1 of 1 images imported/);
    assert.match(dialogs[0],/First-graduation dates saved/);
    assert.equal(saved[1].title,existing.title);
    assert.equal(await page.getByRole('button',{name:'Import Selected',exact:true}).isDisabled(),true);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});
