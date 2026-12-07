import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {XMLParser} from 'fast-xml-parser';
import {getSharedMerchantCatalog,excludedMerchantPath} from '../src/data/commerce/sharedCatalog.server.js';
import {resolvePrintSelection,selectedCartItem} from '../src/lib/commerce/sharedProductGroup.mjs';
import {legacyMerchantTarget} from '../src/lib/commerce/merchantRedirects.mjs';
const catalog=getSharedMerchantCatalog();
test('every eligible catalog offer selects its exact schema SKU and purchasing configuration',()=>{
  for(const {group,offer,entry} of catalog.byOfferId.values()) {
    assert.ok(!excludedMerchantPath(entry.galleryPath));assert.notEqual(offer.product.catalogScope,'expedition');
    const product=group.schema.hasVariant.find(product=>product.sku===offer.id);assert.ok(product);
    assert.equal(product.offers.price,offer.price);assert.equal(product.offers.priceCurrency,offer.currency);
    assert.equal(product.inProductGroupWithID,offer.groupId);
    const selection=resolvePrintSelection(offer.url,group);assert.equal(selection.offer.id,offer.id);
    if(offer.availability==='in_stock') {
      const item=selectedCartItem(group,offer.productKey,entry.image);
      assert.equal(item.imageId,entry.image.id);assert.equal(item.productKey,entry.productKey);
      assert.equal(item.size,offer.size);assert.equal(item.finish,offer.finish);assert.equal(item.unitPrice,offer.price);
      assert.equal(item.shippingRateKey,entry.offer.product.shippingRateKey||entry.productKey);
    } else assert.throws(()=>selectedCartItem(group,offer.productKey,entry.image));
  }
});
test('all published feed IDs and commercial fields agree with the current complete model',()=>{
  const items=new XMLParser({parseTagValue:false}).parse(fs.readFileSync('public/google-merchant-feed.xml','utf8')).rss.channel.item;
  for(const item of items) {
    const row=catalog.byOfferId.get(item['g:id']);assert.ok(row);
    assert.equal(item['g:price'],row.offer.price.toFixed(2)+' '+row.offer.currency);
    assert.equal(item['g:availability'],row.offer.availability);assert.equal(item['g:item_group_id'],row.offer.groupId);
  }
});
test('every old variant has a direct canonical query target without losing attribution',()=>{
  const routing={canonicalById:Object.fromEntries([...catalog.byImageId].map(([id,group])=>[id,new URL(group.canonicalUrl).pathname]))};
  for(const row of catalog.byOfferId.values()) {
    const target=new URL(legacyMerchantTarget(row.entry.offer.link+'?utm_source=google&gclid=sample',routing));
    assert.equal(target.pathname,new URL(row.offer.url).pathname);
    assert.equal(target.searchParams.get('print'),row.offer.productKey);
    assert.equal(target.searchParams.get('gclid'),'sample');
    assert.equal(target.searchParams.get('utm_source'),'google');
    assert.equal(legacyMerchantTarget(target.href,routing),null,'No redirect chain on a new query URL');
  }
});
