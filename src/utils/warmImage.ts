/**
 * Image Warming Utility
 * 
 * Fire-and-forget image pre-warming for the Cloudflare Worker proxy.
 * SSR-safe, no awaits, no error handling, no logging.
 * 
 * Canonical size mapping (do not drift):
 *   s  → grids / dense thumbs only
 *   m  → preview strip, sideboard, ImageBar
 *   l  → primary viewer image (most important path)
 *   xl → slideshow + zoom only
 * 
 * Do NOT warm xl anywhere except slideshow contexts.
 * 
 * CRITICAL: Invalid warm requests poison Cloudflare cache with 400s.
 * All IDs and sizes MUST be validated before warming.
 */

import { getProxySrc } from './imageProxyCore.js';

const warmed = new Set<string>();

// Keep strong references to in-flight preloads so the browser doesn't
// garbage-collect the Image() and cancel the request before it completes.
const inFlight = new Map<string, HTMLImageElement>();

// Valid image ID pattern: must match worker's /img route
const VALID_ID_PATTERN = /^i-[a-zA-Z0-9-]+$/;
const VALID_SIZES = ['s', 'm', 'l', 'xl'];

export function warmImage(
  imageId: string,
  size: 's' | 'm' | 'l' | 'xl' = 'l'
) {
  // SSR guard
  if (typeof window === 'undefined') return;
  
  // HARD validation - invalid warm = cache poison
  if (!imageId || typeof imageId !== 'string') return;
  if (!size || !VALID_SIZES.includes(size)) return;
  
  // Validate ID format strictly - must be i-XXXXXXX
  const trimmedId = imageId.trim();
  if (!VALID_ID_PATTERN.test(trimmedId)) return;

  const key = `${trimmedId}:${size}`;
  if (warmed.has(key)) return;
  warmed.add(key);

  const img = new Image();
  img.decoding = 'async';
  img.loading = 'eager';
  inFlight.set(key, img);

  const cleanup = () => {
    // Keep it around briefly after load/error to reduce thrash.
    setTimeout(() => inFlight.delete(key), 1000);
  };
  img.onload = cleanup;
  img.onerror = cleanup;

  // IMPORTANT: Warm the canonical URL so it hits the same Cloudflare cache key
  // the real <img> requests will use.
  img.src = getProxySrc(trimmedId, size);
}
