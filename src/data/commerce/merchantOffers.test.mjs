import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMerchantVariantPath,
  getMerchantOffersForImage,
} from "./merchantOffers.js";
import { listMerchantLandingVariants } from "./merchantInventory.js";

test("default artwork exposes only the three approved open-edition products", () => {
  const pageUrl = "https://www.k4studios.com/Galleries/Test/i-test-sketch";
  const offers = getMerchantOffersForImage({ image: { id: "i-test" }, galleryPath: "/Galleries/Test", pageUrl });
  assert.deepEqual(offers.map((offer) => offer.productKey), [
    "sketch-5x7-pearl",
    "foundation-8x10-pearl",
    "foundation-11x14-lustre",
  ]);
  assert.deepEqual(offers.map((offer) => offer.price), [25, 75, 150]);
  assert.ok(offers.every((offer) => offer.lane === "open" && offer.availability === "in_stock"));
  assert.equal(offers[0].id, "i-test-sketch");
});

test("variant paths remove the legacy suffix and select a concrete catalog product", () => {
  assert.equal(
    buildMerchantVariantPath("https://www.k4studios.com/Galleries/Test/i-test-sketch", "foundation-8x10-pearl"),
    "https://www.k4studios.com/Galleries/Test/i-test/print/foundation-8x10-pearl",
  );
});

test("canonical inventory has stable unique IDs, no APs, and strict limited/open exclusivity", () => {
  const variants = listMerchantLandingVariants();
  assert.ok(variants.length > 3000);
  assert.equal(new Set(variants.map(({ offer }) => offer.id)).size, variants.length);
  assert.ok(variants.every(({ offer }) => offer.product.unitPrice === offer.price));
  assert.ok(variants.every(({ offer }) => !/artist|proof|\bap\b/i.test(offer.productKey)));
  assert.ok(variants.every(({ offer }) => offer.variantPath.endsWith(`/print/${offer.productKey}`)));
  assert.ok(variants.every(({ image }) => ["show", "normal"].includes(String(image.visibility || "").toLowerCase())));
  assert.ok(variants.every(({ image, allImages }) => allImages.includes(image) || allImages.some((entry) => entry.id === image.id)));

  const lanesByGroup = new Map();
  const seriesByGroup = new Map();
  for (const { offer } of variants) {
    const lanes = lanesByGroup.get(offer.groupId) || new Set();
    lanes.add(offer.lane);
    lanesByGroup.set(offer.groupId, lanes);
    const series = seriesByGroup.get(offer.groupId) || [];
    if (series.at(-1) !== offer.seriesKey) series.push(offer.seriesKey);
    seriesByGroup.set(offer.groupId, series);
  }
  assert.equal([...lanesByGroup.values()].filter((lanes) => lanes.has("open") && lanes.has("limited")).length, 0);
  const seriesRank = { sketch: 1, foundation: 2, chronicle: 3, legend: 4, engrained: 99 };
  assert.ok([...seriesByGroup.values()].every((series) => series.every((key, index) => (
    index === 0 || seriesRank[series[index - 1]] <= seriesRank[key]
  ))));
  assert.ok(variants.some(({ offer }) => offer.lane === "limited"));
  assert.ok(variants.every(({ offer, galleryPath }) => offer.lane !== "engrained" && !galleryPath.includes('/Engrained/')));
});

