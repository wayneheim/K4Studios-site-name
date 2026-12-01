// Series Definitions — Single Source of Truth for series config
// Used by: SeriesOrderModal, GalleryEditorPro, editionState.js
// PRICING: Managed in pricingConfig.json via Edit Pricing button in EditorPro

import {
  formatPrice as formatSharedPrice,
  getSeriesDefinitionMap,
  getSeriesIcons,
  getSeriesPricingEntries,
} from "./pricing/printSeries.js";
import { getOfferedSeries as resolveEffectiveSeries } from "./seriesAvailability.js";

// Series Icons — Unicode symbols for each series level
// Helper to format price for display
export const SERIES_ICONS = getSeriesIcons();

export const SERIES_DEFINITIONS = getSeriesDefinitionMap();

export function formatPrice(amount) {
  return formatSharedPrice(amount);
}

// Get pricing entries as array of {size, price} for a series
// Returns null if no pricing available (display "Call")
// If excludeSizes is provided, filters out excluded sizes for that series
export function getSeriesPricingList(seriesKey, pricingData, excludeSizes = null) {
  const pricingEntries = getSeriesPricingEntries(seriesKey, pricingData, excludeSizes);
  if (pricingEntries.length === 0) return null;

  return pricingEntries.map(({ size, price, displayPrice }) => ({
    size,
    price,
    display: `${size}: ${displayPrice}`,
  }));
}

// Public reads use the published static configuration. Admin saves retain
// their separate POST endpoint; browsing must never probe a function first.
export async function fetchPricingConfig() {
  // Wayne's standing admin exception: tools read live state when opened.
  const admin = typeof window !== 'undefined' && /^\/admin(?:\/|$)/i.test(window.location.pathname);
  if (admin) {
    try {
      const response = await fetch('/.netlify/functions/pricingConfig', { cache: 'no-store' });
      if (!response.ok) throw new Error('Live admin pricing is unavailable');
      const data = await response.json();
      return { pricing:data.pricing || null, descriptions:data.descriptions || null, cardCopy:data.cardCopy || null, infoCopy:data.infoCopy || null };
    } catch (error) {
      console.error('[seriesDefinitions] Live admin pricing could not be loaded:', error);
      return { pricing:null, descriptions:null, cardCopy:null, infoCopy:null };
    }
  }
  try {
    const res = await fetch("/pricingConfig.json");
    if (res.ok) {
      const data = await res.json();
      return {
        pricing: data.pricing || null,
        descriptions: data.descriptions || null,
        cardCopy: data.cardCopy || null,
        infoCopy: data.infoCopy || null,
      };
    }
  } catch (err) {
    console.error("[seriesDefinitions] Static pricing could not be loaded:", err);
  }

  return { pricing: null, descriptions: null, cardCopy: null, infoCopy: null };
}

// ========== SERIES REGISTRY ==========
// Chronicle/Legend assignments are stored in seriesRegistry.json, not in .mjs image files.
// This cache is loaded once and used to enrich image data with series info.

let registryCache = null;
let registryLoadPromise = null;

// Load series registry (cached - for initial page load, not for admin editing)
export async function loadSeriesRegistry() {
  if (registryCache) return registryCache;
  if (registryLoadPromise) return registryLoadPromise;
  
  registryLoadPromise = (async () => {
    try {
      // Always add a querystring cache-buster.
      // We've seen CDN/edge cache a 404 for the bare URL; a querystring reliably bypasses that.
      const cacheBuster = Date.now();
      const res = await fetch(`/data/seriesRegistry.json?_t=${cacheBuster}`, { cache: "no-store" });
      if (res.ok) {
        registryCache = await res.json();
        return registryCache;
      }
    } catch (err) {
      console.warn("[seriesDefinitions] Failed to load series registry:", err.message);
    }
    // Return empty registry on failure
    registryCache = { images: {}, series: {} };
    return registryCache;
  })();
  
  return registryLoadPromise;
}

// Load series registry FRESH from API (bypasses cache, for modals that need latest data)
export async function loadSeriesRegistryFresh() {
  try {
    const cacheBuster = Date.now();
    const res = await fetch(`/.netlify/functions/seriesRegistry?_t=${cacheBuster}`, { 
      cache: "no-store" 
    });
    if (res.ok) {
      const data = await res.json();
      // Update the cache too
      registryCache = data;
      return data;
    }
  } catch (err) {
    console.warn("[seriesDefinitions] Failed to load fresh series registry:", err.message);
  }
  // Fall back to cached version if fresh fetch fails
  return registryCache || { images: {}, series: {} };
}

// Get series ID for an image from the registry
// Registry v2.0 uses composite keys (imageId:galleryPath), so we search for matching prefix
function getSeriesIdFromRegistry(imageId, registry = registryCache) {
  if (!registry || !imageId) return null;
  
  // First try direct lookup (old format)
  let seriesId = registry.images?.[imageId];
  
  // If not found, search for composite keys that start with this imageId
  if (!seriesId && registry.images) {
    for (const [key, sId] of Object.entries(registry.images)) {
      if (key.startsWith(imageId + ":")) {
        seriesId = sId;
        break;
      }
    }
  }
  
  return seriesId;
}

// Get series tiers for an image ID from the registry
export function getSeriesTiersFromRegistry(imageId, registry = registryCache) {
  const seriesId = getSeriesIdFromRegistry(imageId, registry);
  if (!seriesId) return [];
  const series = registry.series?.[seriesId];
  return series?.tiers || [];
}

// Get excludeSizes for an image ID from the registry
// Returns an object like { "foundation": ["11\" x 14\""], "chronicle": [] }
export function getExcludeSizesFromRegistry(imageId, registry = registryCache) {
  const seriesId = getSeriesIdFromRegistry(imageId, registry);
  if (!seriesId) return {};
  const series = registry.series?.[seriesId];
  return series?.excludeSizes || {};
}

export function getSeriesRecordFromRegistry(imageId, registry = registryCache) {
  const seriesId = getSeriesIdFromRegistry(imageId, registry);
  if (!seriesId) return null;
  return registry.series?.[seriesId] || null;
}

export function isOneImageMovieFromRegistry(imageId, registry = registryCache) {
  return Boolean(getSeriesRecordFromRegistry(imageId, registry)?.oneImageMovie);
}

// Helper to get effective series for an image (includes Sketch and Foundation by default)
// Now reads from seriesRegistry instead of image.availableSeries
export function getEffectiveSeries(image, registry = registryCache, options = {}) {
  return resolveEffectiveSeries(image, getSeriesRecordFromRegistry(image?.id, registry), options);
}
