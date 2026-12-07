import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {XMLParser} from 'fast-xml-parser';
import {decodeChapter} from './validate-full-merchant.mjs';
const origin=process.argv[2]||'https://www.k4studios.com';
const parser=new XMLParser({parseTagValue:false,ignoreAttributes:false});
const before=parser.parse(fs.readFileSync('docs/merchant-shared-release-2026-12-07/archive/google-merchant-feed.production.xml','utf8'));
const response=await fetch(origin+'/google-merchant-feed.xml');assert.equal(response.status,200);
const feed=parser.parse(await response.text()),items=feed.rss.channel.item;
assert.equal(items.length,before.rss.channel.item.length);
for(let index=0;index<items.length;index++)assert.deepEqual({...items[index],'g:link':before.rss.channel.item[index]['g:link']},before.rss.channel.item[index]);
const sample=JSON.parse(fs.readFileSync('tmp/shared-products/pilot-manifest.json')).changes;
const report={checkedAt:new Date().toISOString(),origin,feedOffers:items.length,allOtherFeedFieldsPreserved:true,checks:[],passed:false};
const browser=await chromium.launch({headless:true});
try {
 for(const row of sample) {
  const item=items.find(item=>item['g:id']===row.id);assert.equal(item['g:link'],row.after);
  const url=new URL(row.after),r=await fetch(origin+url.pathname+url.search,{redirect:'manual'});assert.equal(r.status,200);
  const page=decodeChapter(await r.text()),group=page.nodes.find(node=>node['@type']==='ProductGroup');
  const product=group.hasVariant.find(product=>product.sku===row.id);assert.ok(product);
  assert.equal(page.canonical,group.url);assert.equal(product.offers.priceCurrency,'USD');
  assert.equal(Number(item['g:price'].split(' ')[0]),Number(product.offers.price));
 }
 report.checks.push({name:'13 hosted offers: direct 200, canonical, initial SKU and price',passed:true});
 for(const id of [sample[0].id,sample.find(row=>row.id.includes('legend-30x40')).id,sample.find(row=>row.id.endsWith('-engrained')).id]) {
  const row=sample.find(row=>row.id===id),url=new URL(row.after),context=await browser.newContext({viewport:{width:1440,height:1100}});
  await context.route('**/*',route=>/\/(?:__k4e|__k4track|edge-event|_state|share-notify)/.test(new URL(route.request().url()).pathname)
    ?route.fulfill({status:204,body:'',headers:{'access-control-allow-origin':'*'}}):route.continue());
  const page=await context.newPage();await page.goto(origin+url.pathname+url.search,{waitUntil:'domcontentloaded'});
  await page.locator('[data-k4-selected-print][data-selection-status="selected"]').waitFor({timeout:30000});
  await page.waitForFunction(()=>[...document.images].some(image=>image.currentSrc.includes('/img/')&&image.naturalWidth>100&&image.getBoundingClientRect().width>100),{timeout:30000});
  await page.locator('[data-cart-btn]:visible').first().click();
  await page.locator('[data-k4-modal-selected-print]').getByRole('button',{name:'Add selected print to cart',exact:true}).click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('k4-native-cart-v1')||'{}').items?.length===1);
  const item=await page.evaluate(()=>JSON.parse(localStorage.getItem('k4-native-cart-v1')).items[0]);
  assert.equal(item.productKey,url.searchParams.get('print'));
  if(id.endsWith('-engrained'))assert.equal(item.imageId,'i-4cdDwZt');
  report.checks.push({id,productKey:item.productKey,imageId:item.imageId,price:item.unitPrice,realPhotoLoaded:true,cartMatched:true});
  await context.close();
 }
 const context=await browser.newContext(),page=await context.newPage();
 await context.route('**/*',route=>/\/(?:__k4e|__k4track|edge-event|_state)/.test(new URL(route.request().url()).pathname)?route.fulfill({status:204,body:''}):route.continue());
 await page.goto(origin+'/Other/Expeditions/echoes-of-the-west-2026',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>[...document.images].some(image=>image.currentSrc.includes('photos.smugmug.com')&&image.naturalWidth>100),{timeout:30000});
 report.checks.push({name:'Existing Expedition live photo delivery',merchantIncluded:false,realPhotoLoaded:true});await context.close();
 report.passed=true;
} catch(error){report.failure=String(error.stack||error);process.exitCode=1;console.error(report.failure);}
finally {await browser.close();const name=origin==='https://www.k4studios.com'?'production':'preview';fs.writeFileSync('tmp/merchant-coordinated/'+name+'-hosted-validation.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));}
