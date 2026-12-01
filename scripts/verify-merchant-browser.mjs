// Local-only behavioral checks against the prebuilt Merchant artifact.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { listMerchantLandingVariants } from '../src/data/commerce/merchantInventory.js';

const origin = 'http://127.0.0.1:4342';
const localUrl = variant => origin+new URL(variant.variantPath,'https://www.k4studios.com').pathname;
const variants = listMerchantLandingVariants();
const wanted = [
  ['open', 'i-C5ZGjMH', 150],
  ['Chronicle', 'i-DRBBHkV', 1100],
  ['Legend', 'i-xpv7z8j', 5000],
  ['Engrained', 'i-Lk9XZKB', 1650],
  ['open-only landscape', 'i-wqJHvpV', 75],
];
const browser = await chromium.launch({headless:true});
const context = await browser.newContext({viewport:{width:1440,height:1050}});
let blockedExternalRequests = 0;
await context.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (url.origin === origin) await route.continue();
  else { blockedExternalRequests++; await route.fulfill({status:204,body:''}); }
});
const page = await context.newPage();
const evidence = {createdAt:new Date().toISOString(),origin,hostedFunctionInvocations:0,imagePixels:'local placeholder; prices and interaction only',samples:[],errors:[]};
page.on('pageerror', error => evidence.errors.push(String(error)));
try {
  for (const [lane,imageId,price] of wanted) {
    const variant = variants.find(v=>v.image.id===imageId && Number(v.offer.price)===price);
    assert.ok(variant,`Missing sample ${lane}`);
    const response = await page.goto(localUrl(variant),{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    assert.equal(response.headers()['x-k4-local-delivery'],'static');
    await page.waitForFunction(()=>!document.querySelector('astro-island[ssr]'),{timeout:30000});
    const selector=page.locator('[data-k4-merchant-variant-selector]');
    await selector.waitFor({state:'visible'});
    assert.equal(await selector.getAttribute('data-product-key'),variant.productKey);
    assert.ok((await selector.innerText()).includes(new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(price)));
    await page.locator('[data-k4-order-selected-print]').click();
    const selected=page.locator('[role="dialog"] [data-k4-selected-product="true"]');
    await selected.waitFor({state:'visible',timeout:15000});
    assert.equal(await selected.getAttribute('data-k4-product-key'),variant.productKey);
    const modalText=await selected.innerText();
    assert.ok(modalText.includes(new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(price)),`${lane}: modal price ${modalText}`);
    await page.getByRole('button',{name:'Close ordering window'}).click();
    await page.locator('[role="dialog"]').waitFor({state:'hidden'});
    evidence.samples.push({lane,imageId,price,productKey:variant.productKey,path:variant.variantPath,static:true,selectedModalMatches:true});
    console.log('PASS selected ordering: '+lane);
  }
  // A dropdown choice stays on this deployment and changes the initial selection.
  const sample=variants.find(v=>v.image.id==='i-C5ZGjMH' && Number(v.offer.price)===150);
  await page.goto(localUrl(sample),{waitUntil:'domcontentloaded'});
  const choice=await page.locator('[data-k4-merchant-offer-select] option').evaluateAll(options=>options.map(o=>({value:o.value,url:o.dataset.url})).find(o=>o.value!==document.querySelector('[data-k4-merchant-offer-select]').value));
  assert.ok(choice);
  await Promise.all([page.waitForURL(url=>url.origin===origin && url.pathname===new URL(choice.url,origin).pathname),page.locator('[data-k4-merchant-offer-select]').selectOption(choice.value)]);
  await page.waitForLoadState('domcontentloaded');
  assert.equal(await page.locator('[data-k4-merchant-variant-selector]').getAttribute('data-product-key'),choice.value);
  evidence.dropdownNavigation={staysOnDeployment:true,productKey:choice.value};
  // Chapter navigation must dismiss the previous artwork's print summary.
  await page.waitForFunction(()=>!document.querySelector('astro-island[ssr]'));
  const next=page.locator('[data-next-btn]:visible').first();
  await next.click();
  await page.waitForFunction(()=>!location.pathname.includes('/print/'));
  await page.locator('[data-k4-merchant-variant-selector]').waitFor({state:'hidden'});
  evidence.chapterNavigation={clearsVariantPath:true,hidesPreviousOffer:true};
  for (const pathname of ['/','/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color/all']) {
    const response=await fetch(origin+pathname);
    assert.equal(response.status,200,pathname);
    const html=await response.text();
    assert.ok(html.includes('<html') && html.includes('</html>'),pathname+' complete HTML');
    const delivery=response.headers.get('x-k4-local-delivery');
    assert.equal(delivery,pathname==='/'?'static':'local-ssr');
    evidence[pathname==='/'?'homepage':'ssrSpotCheck']={path:pathname,status:response.status,delivery,bytes:Buffer.byteLength(html)};
  }
  evidence.server=await (await fetch(origin+'/__merchant-health')).json();
  evidence.blockedBrowserExternalRequests=blockedExternalRequests;
  assert.equal(evidence.errors.length,0,'Browser runtime exceptions');
  evidence.passed=true;
} catch(error) {
  evidence.passed=false;evidence.failure=String(error.stack||error);
  console.error(evidence.failure);
  process.exitCode=1;
} finally {
  fs.writeFileSync('docs/merchant-feed-flip-2026-11-30/browser-verification.json',JSON.stringify(evidence,null,2)+'\n');
  await browser.close();
}
