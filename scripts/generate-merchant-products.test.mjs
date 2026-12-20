import assert from "node:assert/strict";
import test from "node:test";

import { buildCandidateItems, buildDiffReport, parseMerchantFeed, renderMerchantFeed, renderProductSitemap, validateCandidateLinks } from "./generate-merchant-products.mjs";

const baseline = {
  "g:id": "i-test-sketch",
  "g:title": "Exact retained title",
  "g:description": "Exact retained description",
  "g:link": "https://www.k4studios.com/Galleries/Test/i-test-sketch",
  "g:image_link": "https://www.k4studios.com/img/i-test/l.jpg",
  "g:availability": "in_stock",
  "g:price": "25.00 USD",
  "g:condition": "new",
  "g:brand": "K4 Studios",
  "g:mpn": "i-test-sketch",
  "g:identifier_exists": "no",
  "g:google_product_category": "500044",
  "g:product_type": "Galleries > Test",
  "g:size": "5 x 7 in",
};

function variant(productKey, id, price) {
  const product = { productKey, seriesKey: productKey.startsWith("sketch") ? "sketch" : "foundation", seriesLabel: "Foundation Series", size: '8" x 10"', medium: "Professional photographic paper", unitPrice: price, currency: "USD", description: "A print." };
  const offer = { id, groupId: "i-test", imageId: "i-test", lane: "open", productKey, seriesKey: product.seriesKey, seriesLabel: product.seriesLabel, size: product.size, material: product.medium, price, currency: "USD", availability: "in_stock", chapterUrl: "https://www.k4studios.com/Galleries/Test/i-test", link: `https://www.k4studios.com/Galleries/Test/i-test/print/${productKey}`, product };
  return { image: { id: "i-test", title: "Test" }, galleryPath: "/Galleries/Test", offer };
}

test("retained items preserve every archived field except link and required variant attributes", () => {
  const variants = [variant("sketch-5x7-pearl", "i-test-sketch", 25), variant("foundation-8x10-pearl", "i-test-foundation-8x10-pearl", 75)];
  const { items, offerById } = buildCandidateItems({ baselineItems: [baseline], variants });
  const retained = items.find((item) => item["g:id"] === baseline["g:id"]);
  for (const [field, value] of Object.entries(baseline)) {
    if (field !== "g:link") assert.equal(retained[field], value, field);
  }
  assert.equal(retained["g:link"], "https://www.k4studios.com/Galleries/Test/i-test/print/sketch-5x7-pearl");
  assert.equal(retained["g:item_group_id"], "i-test");

  const report = buildDiffReport({ baselineItems: [baseline], candidateItems: items, offerById });
  assert.equal(report.gate.passed, true);
  assert.equal(report.unexpectedChanges.length, 0);
  assert.equal(report.counts.added, 1);
});

test("feed render and parse preserve text metadata", () => {
  const parsed = parseMerchantFeed(renderMerchantFeed([baseline]));
  assert.equal(parsed.length, 1);
  assert.deepEqual(parsed[0], baseline);
});

test("Merchant candidates exclude Engrained even if supplied by an old inventory", () => {
  const woodProduct = { productKey: "engrained-i-wood", seriesKey: "engrained", seriesLabel: "Engrained Series", size: '16" x 24"', medium: "Baltic Birch", unitPrice: 1650, currency: "USD", description: "Wood print." };
  const woodOffer = { id: "i-wood-engrained", groupId: "i-test", imageId: "i-wood", linkedImageId: "i-test", lane: "engrained", productKey: woodProduct.productKey, seriesKey: "engrained", seriesLabel: woodProduct.seriesLabel, size: woodProduct.size, material: woodProduct.medium, price: 1650, currency: "USD", availability: "in_stock", chapterUrl: "https://www.k4studios.com/Other/Engrained/i-wood", link: "https://www.k4studios.com/Other/Engrained/i-wood/print/engrained-i-wood", product: woodProduct };
  const variants = [variant("sketch-5x7-pearl", "i-test-sketch", 25), { image: { id: "i-wood", title: "Wood" }, galleryPath: "/Other/Engrained", offer: woodOffer }];
  const { items, offerById } = buildCandidateItems({ baselineItems: [baseline, { ...baseline, "g:id": woodOffer.id, "g:link": woodOffer.link }], variants });
  assert.equal(items.length, 1);
  assert.equal(items[0]["g:id"], baseline["g:id"]);
  assert.equal(offerById.has(woodOffer.id), false);
  assert.deepEqual(validateCandidateLinks(items, variants), []);
  assert.doesNotMatch(renderProductSitemap(items, "2026-11-30T00:00:00.000Z"), /engrained/i);
});

