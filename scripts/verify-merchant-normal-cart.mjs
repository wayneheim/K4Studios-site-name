// Exercise the ordinary Order/Add to Cart flow on local prebuilt pages.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {listMerchantLandingVariants} from '../src/data/commerce/merchantInventory.js';
const origin='http://127.0.0.1:4342';
const folder='docs/merchant-feed-flip-2026-11-30/';
const build=JSON.parse(fs.readFileSync(folder+'normal-cart-build.json','utf8'));
const variants=listMerchantLandingVariants();
const samples=[['open','i-C5ZGjMH',150],['Chronicle','i-DRBBHkV',1100],['Legend','i-xpv7z8j',5000],['Engrained','i-Lk9XZKB',1650],['open-only landscape','i-wqJHvpV',75],['open mobile','i-C5ZGjMH',150]];
const evidence={createdAt:new Date().toISOString(),buildCompletedAt:build.completedAt,uiMode:'normal-cart',merchantSubmissionReady:false,origin,hostedFunctionInvocations:0,imagePixels:'local placeholders',samples:[],errors:[],blockedExternalRequests:0};
const browser=await chromium.launch({headless:true});
try{
 for(const [lane,imageId,price] of samples){
  const variant=variants.find(v=>v.image.id===imageId&&Number(v.offer.price)===price);
  assert.ok(variant,lane+' sample exists');
  const context=await browser.newContext({viewport:lane.includes('mobile')?{width:390,height:844}:{width:1440,height:1100}});
  await context.route('**/*',async route=>{
   if(new URL(route.request().url()).origin===origin)await route.continue();
   else{evidence.blockedExternalRequests++;await route.fulfill({status:204,body:''});}
  });
  const page=await context.newPage();
  page.on('pageerror',error=>evidence.errors.push(String(error)));
  const response=await page.goto(origin+new URL(variant.offer.link).pathname,{waitUntil:'domcontentloaded'});
  assert.equal(response.status(),200);
  assert.equal(response.headers()['x-k4-local-delivery'],'static');
  await page.waitForFunction(()=>!document.querySelector('astro-island[ssr]'));
  assert.equal(await page.locator('[data-k4-merchant-variant-selector],[data-k4-merchant-offer-select],[data-k4-order-selected-print],[data-k4-selected-product]').count(),0,'No added Merchant UI');
  const order=page.locator('[data-cart-btn]:visible').first();
  assert.equal((await order.innerText()).trim(),'Order','Original Order label');
  await order.click();
  const dialog=page.locator('[data-k4-native-collection-cart]');
  await dialog.waitFor({state:'visible'});
  const amount=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(price);
  const rows=dialog.locator('[data-k4-product-option]');
  await rows.first().waitFor({state:'visible'});
  const rowIndex=await rows.evaluateAll((nodes,expected)=>nodes.findIndex(node=>{
   const value=node.querySelector('[data-k4-option-price]')?.textContent?.trim();
   const size=node.querySelector('[data-k4-option-size]')?.textContent||'';
   const dimensions=text=>(text.match(/[\d.]+/g)||[]).slice(0,2).join('x');
   return value===expected.amount&&dimensions(size)===dimensions(expected.size);
  }),{amount,size:variant.offer.size});
  assert.ok(rowIndex>=0,lane+' actual size/price row');
  assert.equal(await dialog.locator('select,input[type="radio"],[data-k4-selected-product]').count(),0,'Normal cart has no selection controls');
  const row=rows.nth(rowIndex);
  await row.getByRole('button',{name:/^Add(?: to Cart)?$/}).click();
  const cart=await page.evaluate(()=>JSON.parse(localStorage.getItem('k4-native-cart-v1')));
  assert.equal(cart.items.length,1);
  const item=cart.items[0];
  assert.equal(item.productKey,variant.productKey);
  assert.equal(item.imageId,imageId);
  assert.equal(item.unitPrice,price);
  assert.equal(item.quantity,1);
  await dialog.getByRole('button',{name:/View cart with/}).click();
  await dialog.getByRole('heading',{name:'Your Cart',exact:true}).waitFor({state:'visible'});
  assert.ok((await dialog.innerText()).includes(amount));
  await dialog.getByRole('button',{name:'Close ordering window'}).click();
  await dialog.waitFor({state:'hidden'});
  if(lane==='open'){
   await page.locator('[data-next-btn]:visible').first().click();
   await page.waitForFunction(()=>!location.pathname.includes('/print/'));
   assert.equal(await page.locator('[data-k4-merchant-variant-selector],[data-k4-selected-product]').count(),0);
   evidence.chapterNavigation={clearsVariantPath:true,noAddedControls:true};
  }
  evidence.samples.push({lane,imageId,price,productKey:item.productKey,size:item.size,quantity:item.quantity,normalOrderButton:true,addToCartCorrect:true,cartViewVerified:true});
  await context.close();
  console.log('PASS normal cart: '+lane);
 }
 for(const pathname of ['/','/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color/all']){
  const response=await fetch(origin+pathname);assert.equal(response.status,200);
  const html=await response.text();assert.ok(html.includes('<html')&&html.includes('</html>'));
  const delivery=response.headers.get('x-k4-local-delivery');assert.equal(delivery,pathname==='/'?'static':'local-ssr');
  evidence[pathname==='/'?'homepage':'ssrSpotCheck']={path:pathname,status:response.status,delivery,bytes:Buffer.byteLength(html)};
 }
 assert.equal(evidence.errors.length,0,'No browser exceptions');
 evidence.server=await(await fetch(origin+'/__merchant-health')).json();
 evidence.passed=true;
}catch(error){evidence.passed=false;evidence.failure=String(error.stack||error);console.error(evidence.failure);process.exitCode=1;}
finally{fs.writeFileSync(folder+'normal-cart-browser-verification.json',JSON.stringify(evidence,null,2)+'\n');await browser.close();}
