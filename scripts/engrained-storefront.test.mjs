import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {galleryData} from '../src/data/Other/K4-Select-Series/Engrained/Engrained-Series.mjs';
import {listMerchantLandingVariants} from '../src/data/commerce/merchantInventory.js';
import {getSharedMerchantCatalog, getSharedGroupForChapter} from '../src/data/commerce/sharedCatalog.server.js';
import {buildEngrainedCartProduct} from '../src/data/commerce/catalog.js';
import {canonicalMerchantLink} from '../src/lib/commerce/merchantRedirects.mjs';
import {normalizeMerchantHTML} from './lib/normalize-merchant-html.mjs';

const base='/Other/K4-Select-Series/Engrained/Engrained-Series';
const visible=galleryData.filter(image=>image.id!=='i-k4studios' && ['show','normal'].includes(image.visibility));

test('every Engrained artwork is excluded from Merchant inventory and paper-family routing',()=>{
  const catalog=getSharedMerchantCatalog();
  assert.ok(visible.length>0);
  assert.ok(listMerchantLandingVariants().every(entry=>entry.offer.seriesKey!=='engrained' && !entry.galleryPath.includes('/Engrained/')));
  for(const image of visible) {
    assert.equal(catalog.byImageId.has(image.id),false,image.id);
    assert.equal(getSharedGroupForChapter(image.id,base),null);
  }
  assert.ok([...catalog.byOfferId.values()].every(row=>row.offer.seriesKey!=='engrained'));
});

test('Engrained links and schema retain the wood URL even with a stale paper-family map',()=>{
  for(const image of visible) {
    const url=`${base}/${image.id}`;
    const routing={canonicalById:{[image.id]:'/Galleries/Paper/i-paper'},defaultPrintById:{[image.id]:`engrained-${image.id}`}};
    assert.equal(canonicalMerchantLink(url,routing),url);
    const html=`<a href="${url}">Wood print</a><script type="application/ld+json">${JSON.stringify({url})}</script>`;
    assert.equal(normalizeMerchantHTML(html,routing).html,html);
  }
});

test('direct Engrained chapters keep wood images, gallery neighbors and individual cart prices',async()=>{
  const bundled=await build({entryPoints:['src/utils/buildDirectImagePayload.js'],bundle:true,write:false,platform:'node',format:'esm'});
  const {buildDirectImagePayload}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
  const prices=new Set();
  for(const image of visible) {
    const payload=buildDirectImagePayload({allImages:galleryData,initialImageId:image.id,galleryPath:base});
    assert.equal(payload.currentImage.id,image.id);
    assert.equal(payload.productGroup,undefined);
    assert.equal(payload.currentImage.canonicalArtworkPath,undefined);
    assert.ok(payload.currentImage.src.includes(image.id),image.id);
    for(const neighbor of [payload.prevImage,payload.nextImage].filter(Boolean)) {
      assert.ok(visible.some(row=>row.id===neighbor.id));
      assert.equal(neighbor.canonicalArtworkPath,undefined);
    }
    const product=buildEngrainedCartProduct({...image,engrainedId:image.id});
    assert.ok(product,image.id);
    assert.equal(product.size.toLowerCase(),image.imageSize.toLowerCase());
    assert.equal(product.unitPrice,Number(String(image.price).replace(/[^0-9.]/g,'')));
    prices.add(product.unitPrice);
  }
  assert.ok(prices.size>1,'individual artwork prices must not collapse to a generic series price');
});
