import pricingConfig from "../pricingConfig.json" with { type: "json" };
import seriesRegistry from "../seriesRegistry.json" with { type: "json" };
import editionState from '../editionState.json' with { type: 'json' };
import {
  CHRONICLE_PRINT_PRODUCTS,
  FOUNDATION_PRINT_PRODUCTS,
  LEGEND_PRINT_PRODUCTS,
  MERCHANT_SKETCH_PRODUCT,
  buildEngrainedCartProduct,
} from "./catalog.js";
import { resolveImageSeries } from "../seriesAvailability.js";
import { createSeriesIdLookup } from '../../utils/publishedRegistryIndex.mjs';
const publishedSeriesLookup = createSeriesIdLookup(seriesRegistry);
import { galleryData as engrainedGalleryData } from "../Other/K4-Select-Series/Engrained/Engrained-Series.mjs";

export const MERCHANT_SITE_URL = "https://www.k4studios.com";
export const MERCHANT_ENGRAINED_GALLERY_PATH = "/Other/K4-Select-Series/Engrained/Engrained-Series";

const LIMITED_SERIES = new Set(["chronicle", "legend"]);
const SERIES_SORT_ORDER = Object.freeze({ sketch: 1, foundation: 2, chronicle: 3, legend: 4, engrained: 99 });
const PRODUCTS_BY_SERIES = Object.freeze({
  sketch: Object.freeze([MERCHANT_SKETCH_PRODUCT]),
  foundation: FOUNDATION_PRINT_PRODUCTS,
  chronicle: CHRONICLE_PRINT_PRODUCTS,
  legend: LEGEND_PRINT_PRODUCTS,
});
const PAPER_IMAGE_IDS_WITH_ENGRAINED_OFFER = new Set(engrainedGalleryData
  .filter((image) => {
    const visibility = String(image?.visibility ?? "show").trim().toLowerCase();
    const availability = String(image?.availability || "").trim().toLowerCase();
    return image?.linkedImageId && image?.price && image?.imageSize
      && !["", "hide", "hidden", "ghost", "non", "none", "offline", "sold", "sold-out", "unavailable"].includes(visibility)
      && !["offline", "sold", "sold-out", "unavailable"].includes(availability);
  })
  .map((image) => image.linkedImageId));

function freezeOffer(offer) {
  return Object.freeze({ ...offer, product: Object.freeze({ ...offer.product }) });
}

function normalizePageUrl(pageUrl = "") {
  const value = String(pageUrl || "").trim().replace(/\/+$/, "");
  return value.replace(/-sketch$/i, "").replace(/\/print\/[^/?#]+$/i, "");
}

function excludedSizeSet(excludeSizes, seriesKey) {
  return new Set((excludeSizes?.[seriesKey] || []).map((size) => String(size).replace(/[\s\"\u00d7]/g, "").toLowerCase()));
}

function normalizedSize(size) {
  return String(size || "").replace(/[\s\"\u00d7]/g, "").toLowerCase();
}

function countForSize(counts, size) {
  const target = normalizedSize(size);
  const entry = Object.entries(counts || {}).find(([candidate]) => normalizedSize(candidate) === target);
  return Number(entry?.[1]) || 0;
}

function assertCatalogPrice(product) {
  const configured = Number(pricingConfig?.pricing?.[product.seriesKey]?.[product.size]);
  if (!Number.isFinite(configured) || configured !== Number(product.unitPrice)) {
    throw new Error(
      `Merchant price mismatch for ${product.productKey}: catalog=${product.unitPrice}, pricingConfig=${configured}`,
    );
  }
}

export function buildMerchantVariantPath(pageUrl, productKey) {
  const chapterUrl = normalizePageUrl(pageUrl);
  if (!chapterUrl || !productKey) return "";
  return `${chapterUrl}/print/${encodeURIComponent(String(productKey))}`;
}

export function buildMerchantOfferId(imageId, productKey) {
  const cleanImageId = String(imageId || "").replace(/-sketch$/i, "");
  if (productKey === MERCHANT_SKETCH_PRODUCT.productKey) return `${cleanImageId}-sketch`;
  return `${cleanImageId}-${productKey}`;
}

export function getMerchantOffersForImage({ image, galleryPath = "", pageUrl = "" }) {
  if (!image?.id || !pageUrl) return [];
  if (String(galleryPath).includes("/Engrained/Engrained-Series")) return [];

  const chapterUrl = normalizePageUrl(pageUrl);
  const { seriesId, seriesRecord, tiers } = resolveImageSeries({
    image,
    galleryPath,
    registry: seriesRegistry,
    lookup: publishedSeriesLookup,
  });
  const excludeSizes = seriesRecord?.excludeSizes || image?._excludeSizes || {};
  const lane = tiers.some((key) => LIMITED_SERIES.has(key)) ? "limited" : "open";
  // An Engrained release is itself a limited physical offer for the artwork.
  // Do not advertise paper open editions beside it. Paper Chronicle/Legend
  // rungs remain valid limited variants for the same artwork group.
  if (lane === "open" && PAPER_IMAGE_IDS_WITH_ENGRAINED_OFFER.has(image.id)) return [];

  const orderedTiers = [...tiers].sort((left, right) => (
    (SERIES_SORT_ORDER[left] ?? 999) - (SERIES_SORT_ORDER[right] ?? 999)
  ));

  return Object.freeze(orderedTiers.flatMap((seriesKey) => {
    const excluded = excludedSizeSet(excludeSizes, seriesKey);
    return (PRODUCTS_BY_SERIES[seriesKey] || [])
      .filter((product) => product.checkoutEnabled && !excluded.has(normalizedSize(product.size)))
      .map((product) => {
        assertCatalogPrice(product);
        const id = buildMerchantOfferId(image.id, product.productKey);
        const sold = countForSize(seriesRecord?.editionData?.[seriesKey]?.soldBySize, product.size);
        const availability = product.editionLimit && sold >= product.editionLimit ? "out_of_stock" : "in_stock";
        return freezeOffer({
          id,
          groupId: String(image.id).replace(/-sketch$/i, ""),
          identity: String(image.id).replace(/-sketch$/i, ""),
          imageId: String(image.id).replace(/-sketch$/i, ""),
          seriesId: seriesId || null,
          lane,
          productKey: product.productKey,
          seriesKey: product.seriesKey,
          seriesLabel: product.seriesLabel,
          size: product.size,
          material: product.medium,
          finish: product.finish,
          price: Number(product.unitPrice),
          currency: product.currency,
          availability,
          chapterUrl,
          variantPath: buildMerchantVariantPath(chapterUrl, product.productKey),
          link: buildMerchantVariantPath(chapterUrl, product.productKey),
          product,
        });
      });
  }));
}

export function getEngrainedMerchantOffersForImage({ image, pageUrl = "" }) {
  const visibility = String(image?.visibility ?? "show").trim().toLowerCase();
  const unavailable = /^(?:hide|hidden|ghost|none|non|offline|sold|sold[-_ ]?out|unavailable)$/.test(visibility)
    || /^(?:offline|sold|sold[-_ ]?out|unavailable)$/.test(String(image?.availability || "").trim().toLowerCase());
  if (!image?.id || unavailable || !pageUrl) return [];

  const product = buildEngrainedCartProduct({
    engrainedId: image.id,
    price: image.price,
    imageSize: image.imageSize,
    editionSize: image.editionSize,
    url: normalizePageUrl(pageUrl),
  });
  if (!product?.checkoutEnabled) return [];

  const inventory = image.inventory || editionState[`${image.id}:engrained`];
  let availability = "in_stock";
  if (inventory && typeof inventory === "object") {
    // Numbered editions can be produced to order. Printed shelf stock controls
    // quick shipping; checkout eligibility uses edition slots not yet sold.
    const remaining = Math.max(0, product.editionLimit - Number(inventory.sold || 0));
    if (remaining <= 0) availability = "out_of_stock";
  }

  const chapterUrl = normalizePageUrl(pageUrl);
  const id = `${image.id}-engrained`;
  return Object.freeze([freezeOffer({
    id,
    groupId: image.linkedImageId || image.id,
    identity: image.linkedImageId || image.id,
    imageId: image.id,
    linkedImageId: image.linkedImageId || null,
    seriesId: null,
    lane: "engrained",
    productKey: product.productKey,
    seriesKey: product.seriesKey,
    seriesLabel: product.seriesLabel,
    size: product.size,
    material: product.medium,
    finish: product.finish,
    price: Number(product.unitPrice),
    currency: product.currency,
    availability,
    chapterUrl,
    variantPath: buildMerchantVariantPath(chapterUrl, product.productKey),
    link: buildMerchantVariantPath(chapterUrl, product.productKey),
    product,
  })]);
}

export function enumerateMerchantOffers(entries = []) {
  return Object.freeze(entries.flatMap((entry) => (
    entry?.engrained
      ? getEngrainedMerchantOffersForImage(entry)
      : getMerchantOffersForImage(entry)
  )));
}

export function getMerchantOfferById(offers, offerId) {
  return (offers || []).find((offer) => offer.id === offerId) || null;
}

