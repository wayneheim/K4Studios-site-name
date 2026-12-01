import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateCheckoutQuote} from '../../src/lib/commerce/server/checkoutQuote.js';
import {buildPayPalBreakdown} from '../src/paypalLineItems.js';

const shippingConfig={mode:'live',productRatesCents:{small:700,medium:800,large:1000,limited:3000},engrainedBandsCents:{upTo24:11500,upTo36:11500,upTo50:15000}};
const taxConfig={mode:'live',defaultRule:{rateBasisPoints:675,taxShipping:true,label:'Test tax'}};
const item=(quantity=1,extra={})=>({productKey:'small',currency:'USD',editionType:'open',editionLimit:null,seriesKey:'sketch',fulfillment:'smugmug-manual',quantity,lineTotalCents:1000*quantity,...extra});
const quote=(items,promotion=null)=>calculateCheckoutQuote({verifiedItems:items,destination:{countryCode:'US',stateCode:'OH'},shippingConfig,taxConfig,promotion});

test('four open prints do not qualify; five copies of one print do',()=>{
  assert.equal(quote([item(4)]).combinedShippingDiscountCents,0);
  const q=quote([item(5)]);
  assert.equal(q.shippingSubtotalCents,2100);
  assert.equal(q.combinedShippingDiscountCents,315);
  assert.equal(q.shippingCents,1785);
  assert.equal(q.tax.taxableCents,5000+1785);
  assert.equal(buildPayPalBreakdown(q).shipping.value,'17.85');
});
test('five open prints across sizes qualify after existing combined rates',()=>{
  const q=quote([item(2),item(2,{productKey:'medium'}),item(1,{productKey:'large'})]);
  assert.equal(q.shippingSubtotalCents,2500);
  assert.equal(q.combinedShippingDiscountCents,375);
  assert.equal(q.shippingCents,2125);
});
test('limited editions and Engrained neither qualify nor receive a discount',()=>{
  const limited=item(5,{productKey:'limited',seriesKey:'chronicle',editionType:'numbered',editionLimit:25,fulfillment:'k4-manual'});
  const panel=item(5,{productKey:'panel',seriesKey:'engrained',fulfillment:'engrained',size:'20 x 30'});
  for(const excluded of [limited,panel]){
    assert.equal(quote([excluded]).combinedShippingDiscountCents,0);
    assert.equal(quote([item(4),excluded]).combinedShippingDiscountCents,0);
    const mixed=quote([item(5),excluded]);
    assert.equal(mixed.combinedShippingDiscountCents,315);
    assert.equal(mixed.shippingCents,quote([excluded]).shippingCents+1785);
  }
});
test('mixed editions in one fulfillment group retain full excluded shipping',()=>{
  const excluded=item(1,{productKey:'large',editionType:'ap',editionLimit:1});
  const q=quote([item(5),excluded]);
  assert.equal(q.shippingSubtotalCents,2750);
  assert.equal(q.combinedShippingDiscountCents,263);
  assert.equal(q.shippingCents,2487);
});
test('shipping coupons apply to remaining shipping without double counting',()=>{
  const base=quote([item(5)]);
  const q=quote([item(5)],{id:'free',shippingDiscountCents:base.shippingCents});
  assert.equal(q.shippingCents,0);
  assert.equal(q.shippingDiscountCents,2100);
  assert.equal(q.combinedShippingDiscountCents,315);
  assert.equal(q.promotionShippingDiscountCents,1785);
});
