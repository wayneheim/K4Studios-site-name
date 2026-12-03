// All API writes are intercepted; real gallery and graduation files cannot be
// modified. The existing local Astro server supplies EditorPro and the tool UI.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base='http://127.0.0.1:4321';
const source='src/data/Other/Photo-Shoots/Pennsylvannia/OBV-Fall-Cowboys-25.mjs';
const target='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West';
test('EditorPro links to the converter; source, editable metadata, destination, single-step creation and result counts work', {timeout:90000},async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}}),writes=[],errors=[];
    let requireApproval=false;
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==base)return route.abort();
      if(url.pathname==='/.netlify/functions/createExpedition'){
        const action=url.searchParams.get('action');
        if(action==='options')return route.fulfill({json:{sources:[{path:source,label:'Pennsylvannia / OBV-Fall-Cowboys-25.mjs'}],landings:[{href:target,label:'Painterly / Facing History / Wild West'},{href:'/Galleries/Fine-Art-Photography',label:'Fine Art Photography'}]}});
        if(action==='source')return route.fulfill({json:{sourceDataset:source,title:'OBV Fall Cowboys 25',year:2025,galleryUrl:'https://wayne-heim.smugmug.com/Other/Photo-Shoots/Test/OBV-Fall-Cowboys-25',total:108,registered:null}});
        assert.equal(request.method(),'POST');const body=request.postDataJSON();writes.push({action,body});
        if(action==='preview'&&requireApproval&&body.allowApiFetch!==true)return route.fulfill({status:409,json:{error:'Some images are missing display URLs.',code:'MISSING_IMAGE_URLS',missingCount:1}});
        const review={title:body.title,slug:body.slug,total:108,matched:80,newGraduations:79,graduated:81,date:'2026-12-01',trackingFile:source.replace('.mjs','.graduated.json'),previewToken:'review-token',manifestUpdatedAt:'2026-12-01T17:00:00Z',previewImages:[],matchedImages:[{id:'i-Test1',homes:[target+'/Color']}],path:'/Other/Expeditions/'+body.slug};
        if(action==='preview')return route.fulfill({json:review});
        assert.equal(action,'create');assert.equal(body.previewToken,'review-token');
        return route.fulfill({json:{...review,created:true,notice:'Listing prepared for site and commerce publish. Automatic SmugMug refresh integration is pending.'}});
      }
      if(url.pathname.startsWith('/.netlify/functions/'))return route.fulfill({json:{ok:true,images:{},series:{}}});
      if(url.pathname==='/'+source&&url.searchParams.has('_t'))return route.fulfill({contentType:'text/javascript',body:'export const galleryData = [{id:"i-test1",title:"Test",sortOrder:1}];'});
      return route.continue();
    });
    await page.goto(base+'/admin/GalleryEditor?file='+encodeURIComponent('/'+source));
    await page.locator('astro-island[component-url*="GalleryEditorPro"]:not([ssr])').waitFor();
    await page.waitForFunction(()=>document.querySelector('select[aria-label="Gallery dataset"]')?.value.includes('OBV-Fall-Cowboys-25'));
    const link=page.getByRole('link',{name:'Create Expedition',exact:true});
    assert.equal(new URL(await link.getAttribute('href'),base).searchParams.get('source'),'/'+source);
    assert.equal(await page.getByRole('button',{name:'Make Data Backup'}).innerText(),'Backup');
    await page.goto(new URL(await link.getAttribute('href'),base).href);
    await page.waitForFunction(()=>document.querySelector('input[aria-label="Expedition title"]')?.value==='OBV Fall Cowboys 25');
    await page.getByLabel('Expedition title',{exact:true}).fill('Old Bedford Village 2025');
    assert.equal(await page.getByLabel('Page address',{exact:true}).inputValue(),'old-bedford-village-2025');
    await page.getByLabel('Graduation landing page',{exact:true}).selectOption('/Galleries/Fine-Art-Photography');
    await page.getByLabel('Expedition title',{exact:true}).fill('OBV 2025 Expedition');
    await page.getByRole('button',{name:'Create Expedition listing',exact:true}).click();
    await page.getByRole('heading',{name:'Expedition created: OBV 2025 Expedition',exact:true}).waitFor();
    assert.equal(writes.length,2);
    assert.deepEqual(writes.map(write=>write.action),['preview','create']);
    assert.equal(writes[0].body.graduationHref,'/Galleries/Fine-Art-Photography');
    assert.match(await page.getByRole('status').innerText(),/108 images in gallery.*81 graduated/);
    assert.equal(await page.locator('main img').count(),0);
    assert.equal(await page.getByText('Review matched IDs',{exact:true}).count(),0);
    assert.equal(writes.filter(write=>write.action==='create').length,1);
    assert.equal(writes.at(-1).body.sourceDataset,source);
    assert.equal(writes.at(-1).body.slug,'obv-2025-expedition');
    assert.match(await page.getByText('Listing prepared for site and commerce publish.',{exact:false}).innerText(),/refresh integration is pending/);
    assert.equal(await page.getByRole('link',{name:/Open Expedition/}).getAttribute('href'),'/Other/Expeditions/obv-2025-expedition');
    requireApproval=true;
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('input[aria-label="Expedition title"]')?.value==='OBV Fall Cowboys 25');
    const beforeCancel=writes.length;
    page.once('dialog',async dialog=>{assert.match(dialog.message(),/1 image.*missing display URLs/);await dialog.dismiss();});
    await page.getByRole('button',{name:'Create Expedition listing',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('fieldset')?.disabled);
    assert.deepEqual(writes.slice(beforeCancel).map(write=>write.action),['preview']);
    assert.equal(await page.getByRole('heading',{name:/Expedition created:/}).count(),0);
    const beforeApproval=writes.length;
    page.once('dialog',dialog=>dialog.accept());
    await page.getByRole('button',{name:'Create Expedition listing',exact:true}).click();
    await page.getByRole('heading',{name:'Expedition created: OBV Fall Cowboys 25',exact:true}).waitFor();
    const approved=writes.slice(beforeApproval);
    assert.deepEqual(approved.map(write=>write.action),['preview','preview','create']);
    assert.equal(approved[0].body.allowApiFetch,undefined);
    assert.equal(approved[1].body.allowApiFetch,true);
    assert.equal(approved[2].body.allowApiFetch,true);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
