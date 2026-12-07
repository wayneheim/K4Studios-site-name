import assert from 'node:assert/strict';
import test from 'node:test';
import { getProofCases } from './poc/shared-products/models.mjs';
import { getEngrainedMerchantOffersForImage } from '../src/data/commerce/merchantOffers.js';
import { buildSharedProductGroup, resolvePrintSelection, selectedCartItem, sharedFeedItems,
  selectionUrl, chapterNavigationUrl, legacyPrintRedirect } from '../src/lib/commerce/sharedProductGroup.mjs';

const cases = await getProofCases();
test('one ProductGroup covers every authoritative offer, retaining Merchant identity and grouping', () => {
  for (const proof of cases.filter(x => x.group.offers.length)) {
    const group = proof.group;
    assert.equal(group.schema.hasVariant.length, group.offers.length);
    for (const [index, offer] of group.offers.entries()) {
      const schema = group.schema.hasVariant[index];
      assert.equal(schema.sku, offer.id);
      assert.equal(schema.inProductGroupWithID, offer.groupId);
      assert.equal(schema.offers.price, offer.price);
      assert.equal(schema.offers.url, offer.url);
      const item = sharedFeedItems(group).find(x => x.id === offer.id);
      if (offer.product.catalogScope === 'expedition') assert.equal(item, undefined);
      else { assert.equal(item.price, offer.price.toFixed(2) + ' ' + offer.currency); assert.equal(item.item_group_id, offer.groupId); }
    }
  }
});
test('query and legacy selections produce the exact allowed cart product, size, finish, amount and quantity', () => {
  for (const { group, image } of cases) for (const offer of group.offers.filter(x => x.availability === 'in_stock')) {
    assert.equal(resolvePrintSelection(offer.url, group).offer.productKey, offer.productKey);
    const cart = selectedCartItem(group, offer.productKey, image);
    assert.equal(cart.productKey, offer.productKey); assert.equal(cart.unitPrice, offer.price);
    assert.equal(cart.size, offer.size); assert.equal(cart.finish, offer.finish); assert.equal(cart.quantity, 1);
    assert.equal(resolvePrintSelection(group.canonicalUrl + '/print/' + offer.productKey, group).offer.id, offer.id);
  }
});
test('sold-out, retired, invalid and duplicate selections never silently choose another product', () => {
  for (const lane of ['sold-out', 'retired']) {
    const proof = cases.find(x => x.lane === lane), key = cases.find(x => x.lane === 'chronicle').group.offers[0].productKey;
    assert.notEqual(resolvePrintSelection(selectionUrl(proof.group.canonicalUrl, key), proof.group).status, 'selected');
    assert.throws(() => selectedCartItem(proof.group, key, proof.image));
  }
  const proof = cases[0];
  assert.equal(resolvePrintSelection(proof.group.canonicalUrl + '?print=retired-product', proof.group).status, 'unavailable');
  assert.equal(resolvePrintSelection(proof.group.canonicalUrl + '?print=&print=x', proof.group).status, 'unavailable');
  assert.equal(resolvePrintSelection(proof.group.canonicalUrl, proof.group).status, 'ordinary');
});
test('published price revisions agree in feed/schema/cart and inconsistent source prices stop the build', () => {
  const proof = cases[0], original = proof.group.offers[0];
  const changed = { ...original, price: original.price + 3, product: { ...original.product, unitPrice: original.price + 3 } };
  const group = buildSharedProductGroup({ image: proof.image, canonicalUrl: proof.group.canonicalUrl, offers: [changed] });
  assert.equal(sharedFeedItems(group)[0].price, changed.price.toFixed(2) + ' USD');
  assert.equal(group.schema.hasVariant[0].offers.price, changed.price);
  assert.equal(selectedCartItem(group, changed.productKey, proof.image).unitPrice, changed.price);
  assert.throws(() => buildSharedProductGroup({ image: proof.image, canonicalUrl: proof.group.canonicalUrl,
    offers: [{ ...original, price: original.price + 1 }] }), /must agree/);
});
test('Graduation removes Expedition purchasing and Expeditions never enter the Merchant feed', () => {
  for (const proof of cases.filter(x => x.expeditionSlug)) assert.deepEqual(sharedFeedItems(proof.group), []);
  const graduated = cases.find(x => x.lane === 'graduated');
  assert.equal(graduated.group.schema, null);
  assert.equal(resolvePrintSelection(graduated.group.canonicalUrl + '?print=old-option', graduated.group).status, 'released');
  assert.throws(() => selectedCartItem(graduated.group, 'old-option', graduated.image));
});
test('limited stock quantities are bounded and availability cannot reopen an edition', () => {
  const proof = cases.find(x => x.lane === 'chronicle'), original = proof.group.offers[0];
  const group = buildSharedProductGroup({ image: proof.image, canonicalUrl: proof.group.canonicalUrl,
    offers: [original], remainingByKey: { [original.productKey]: 1 } });
  assert.equal(selectedCartItem(group, original.productKey, proof.image).quantity, 1);
  assert.throws(() => selectedCartItem(group, original.productKey, proof.image, 2));
});
test('Engrained availability follows unsold edition slots, not printed shelf stock', () => {
  const image = { id: 'i-proofwood', visibility: 'show', price: '$1000', imageSize: '20 x 24', editionSize: 5,
    inventory: { printed: 1, sold: 1, inStock: 0 } };
  const args = { image, pageUrl: 'https://www.k4studios.com/Other/Engrained/i-proofwood' };
  assert.equal(getEngrainedMerchantOffersForImage(args)[0].availability, 'in_stock');
  assert.equal(getEngrainedMerchantOffersForImage({ ...args, image: { ...image, inventory: { printed: 5, sold: 5, inStock: 0 } } })[0].availability, 'out_of_stock');
});
test('navigation and compatibility redirects retain attribution and one parent canonical', () => {
  const url = '/Galleries/Test/i-ABC?print=foundation-8x10-pearl&utm_source=google&gclid=123#details';
  assert.equal(chapterNavigationUrl(url, '/Galleries/Test/i-ABC', true), url);
  assert.equal(chapterNavigationUrl(url, '/Galleries/Test/i-DEF', false), '/Galleries/Test/i-DEF?utm_source=google&gclid=123#details');
  assert.equal(legacyPrintRedirect('/Galleries/Test/i-ABC/print/foundation-8x10-pearl?utm_source=google&gclid=123'),
    '/Galleries/Test/i-ABC?utm_source=google&gclid=123&print=foundation-8x10-pearl');
  for (const proof of cases) assert.ok(!proof.group.schema || !proof.group.schema.url.includes('?'));
  const family = cases.find(proof => proof.legacy);
  assert.equal(new URL(legacyPrintRedirect(family.legacy.route + '/print/' + family.group.offers.at(-1).productKey,
    family.route), 'https://www.k4studios.com').pathname, family.route);
  assert.ok(family.group.offers.some(offer => offer.seriesKey === 'chronicle'));
  assert.ok(family.group.offers.some(offer => offer.seriesKey === 'engrained'));
  assert.ok(family.group.offers.every(offer => offer.groupId === family.group.groupId));
});
