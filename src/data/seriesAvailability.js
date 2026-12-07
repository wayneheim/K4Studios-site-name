import { getOfferedEditionSizes } from './editionPolicy.js';

export const DEFAULT_AVAILABLE_SERIES = ["foundation"];

const MANAGED_SERIES = new Set(["sketch", "foundation", "chronicle", "legend"]);

function pathToDatasetPath(galleryPath = "") {
  const clean = String(galleryPath || "").replace(/^\/+/, "").replace(/\/+$/, "");
  return clean ? `/src/data/${clean}.mjs` : "";
}

export function findSeriesId(imageId, galleryPath, registry = null) {
  if (!imageId || !registry?.images) return null;

  const candidates = [
    `${imageId}:${pathToDatasetPath(galleryPath)}`,
    `${imageId}:${galleryPath}`,
    imageId,
  ].filter(Boolean);

  for (const key of candidates) {
    if (registry.images[key]) return registry.images[key];
  }

  for (const [key, seriesId] of Object.entries(registry.images)) {
    if (key.startsWith(`${imageId}:`)) return seriesId;
  }

  return null;
}

export function getConfiguredSeries(image, seriesRecord = null) {
  if (seriesRecord && Array.isArray(seriesRecord.tiers)) {
    return seriesRecord.tiers.filter((tier) => MANAGED_SERIES.has(tier));
  }

  if (image?._hasSeriesOverride === true || Array.isArray(image?.availableSeries)) {
    return (image?.availableSeries || []).filter((tier) => MANAGED_SERIES.has(tier));
  }

  return [...DEFAULT_AVAILABLE_SERIES];
}

export function getEffectiveSeries(image, seriesRecord = null) {
  const series = getConfiguredSeries(image, seriesRecord);

  if (!image?.noSketch && !series.includes("sketch")) {
    series.unshift("sketch");
  }

  return series.filter((tier) => tier !== "engrained");
}

// Public offers are separate from stored assignments used by the editor.
export function getSeriesWithEnabledSizes(series, excludedSizes = {}) {
  return series.filter(tier => !['chronicle', 'legend'].includes(tier) || getOfferedEditionSizes(tier, excludedSizes).length > 0);
}

export function getOfferedSeries(image, seriesRecord = null, { merchantSketch = false } = {}) {
  const series = getEffectiveSeries(image, seriesRecord);
  if (merchantSketch) return series.includes("sketch") ? ["sketch"] : [];
  const excludedSizes = seriesRecord?.excludeSizes || image?._excludeSizes || {};
  const isLimited = tier => tier === "chronicle" || tier === "legend";
  // Disabled limited tiers must not hide the artwork's open-edition offers.
  // Sales counts are deliberately ignored: selling out does not reopen a work.
  const limited = getSeriesWithEnabledSizes(series, excludedSizes).filter(isLimited);
  return limited.length > 0 ? limited : series.filter(tier => !isLimited(tier));
}

export function resolveImageSeries({ image, galleryPath, registry, merchantSketch = false, lookup = null }) {
  const seriesId = lookup ? lookup(image?.id, galleryPath) : findSeriesId(image?.id, galleryPath, registry);
  const seriesRecord = seriesId ? registry?.series?.[seriesId] || null : null;

  return {
    seriesId,
    seriesRecord,
    tiers: getOfferedSeries(image, seriesRecord, { merchantSketch }),
  };
}
