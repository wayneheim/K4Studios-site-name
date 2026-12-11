/**
 * K4 Studios Image Proxy + Gateway + Image Page Policy Worker
 *
 * NOTE:
 * This worker is SEO-critical infrastructure.
 * Do not introduce UA-based behavior or refactor without review.
 * Same URL must always return same bytes.
 *
 * Canonical invariants:
 * 1) /img/{id}/{size} MUST be deterministic: same URL = same bytes (no UA-based sizing).
 * 2) Bots may influence indexing ONLY via status codes on IMAGE PAGES (~301/410), never image bytes.
 * 3) Never redirect to SmugMug. Never leak origin URLs.
 *
 * Responsibilities:
 * - /img/{id}/{size} - proxy image bytes from SmugMug using image-manifest.json
 * - Image pages (/Galleries/, /Other/) - canonicalization + 410 policy
 * - Gateway layer - country block (HTML only), scraper UA block (HTML only)
 * - /track - analytics event ingestion (POST)
 * - /admin/analytics - password-protected analytics dashboard
 */

// ═══════════════════════════════════════════════════════════════════════════
// SHARED MODULES (Phase 1 extraction)
// ═══════════════════════════════════════════════════════════════════════════
import { resolveR2Delivery } from './src/images/r2-delivery.js';
import { handleImageView } from './src/images/acquisition.js';
import { retainedImageRequest } from './src/images/retained-route.js';
import { preparedBrowserResponse } from './src/images/browser-response.js';
import {
  ALLOWED_BOTS,
  BLOCKED_BOTS,
  BLOCKED_IP_PREFIXES,
  DATACENTER_PREFIXES,
  VERIFIED_BOTS,
  DATACENTER_CITIES,
  DATACENTER_ASNS,
  hashIP,
  classifyUA,
  isBlockedIP,
  isDatacenterIP,
  getVerifiedBotName,
  isVerifiedSearchBot,
  getGeoFromRequest,
  detectDevice,
  isSyntheticTraffic
} from './src/shared/index.js';
import {
  isCoordinatedProxyCrawlRequest,
  shouldPersistAnalyticsEvent
} from './src/shared/analytics-write-gate.js';
import { isRotatingProxyCrawlRequest } from './src/shared/rotating-proxy-crawl.js';

// ═══════════════════════════════════════════════════════════════════════════
// ANALYTICS (Phase 4 — single namespace entry point)
// Worker imports only from analytics barrel. No deep imports allowed.
// ═══════════════════════════════════════════════════════════════════════════
import {
  handleDashboardRequest,
  handleTrackRequest,
  handleTrackOptions,
  handleEdgeEvent,
  isSearchBot,
  logEdgeEvent,
  logArtView,
  logVerifiedBot
} from './src/analytics/index.js';

// Cache-bust parameter to avoid waiting on Cloudflare's cached manifest after deploys.
// Update this when you need the worker to pick up a newly deployed manifest immediately.
const MANIFEST_URL = "https://www.k4studios.com/image-manifest.json?v=20261208-imports-de82cf7eeb44";
const SMUGMUG_ORIGIN = "https://photos.smugmug.com";
const IMAGE_ID_MAP_URL = "https://www.k4studios.com/imageIdMap.json?v=20260714-artist-ride-signed";
const MANIFEST_CACHE_TTL = 3600; // seconds
const IMAGE_CACHE_KEY_VERSION = "20260624-merchant-jpeg";
const UPSTREAM_IMAGE_ACCEPT = "image/jpeg,image/png,image/gif;q=0.9,*/*;q=0.5";

// --------------------
// SIZE FALLBACK CHAINS
// --------------------
const SIZE_FALLBACK = {
  xl: ["xl", "l", "m", "s", "src"],
  l:  ["l", "m", "s", "xl", "src"],
  m:  ["m", "s", "l", "src"],
  // Never fall back to XL for grid thumbnails
  s:  ["s", "m", "src"],
  src:["src", "s", "m", "l", "xl"]
};

// --------------------
// VISITOR ID (k4_vid cookie)
// Single Population Doctrine: 1 cookie = 1 human
// --------------------
const K4_VID_COOKIE_NAME = 'k4_vid';

/**
 * Parse k4_vid from Cookie header
 */
function getVisitorIdFromRequest(request) {
  const cookieHeader = request.headers.get('Cookie');
  if (!cookieHeader) return null;
  
  const match = cookieHeader.match(new RegExp(`(?:^|;)\\s*${K4_VID_COOKIE_NAME}=([^;]+)`));
  return match ? match[1] : null;
}

/**
 * In-memory cache for blocked IPs.
 * Loaded once from D1, refreshed every 60s or on block/unblock.
 * Avoids 1 D1 query per /img/ request (—30 images/page = massive savings).
 */
let blockedIpCache = new Set();
let blockedIpCacheTime = 0;
const BLOCKED_IP_CACHE_TTL = 60_000; // 60 seconds
let botIntelEnabledCache = true;
let botIntelEnabledCacheTime = 0;
let botBlockEnabledCache = true;
let botBlockEnabledCacheTime = 0;
let botFrictionEnabledCache = true;
let botFrictionEnabledCacheTime = 0;
let imageProxyFetchLogTableInitPromise = null;

// Best-effort in-memory crawl guard for anonymous rapid image traversal.
// This is intentionally lightweight and only targets suspicious image-page hopping.
const RAPID_IMAGE_WINDOW_MS = 120000;
const RAPID_IMAGE_SOFT_THRESHOLD = 5;
const RAPID_IMAGE_HARD_THRESHOLD = 8;
const RAPID_IMAGE_BLOCK_MS = 600000;
const RAPID_IMAGE_DELAY_MS = 900;
const RAPID_IMAGE_STATE_MAX = 5000;
let rapidImageTraversalState = new Map();

const MICROSOFT_BOT_ASNS = new Set([8075]);

async function ensureImageProxyFetchLogTable(env) {
  if (!env?.DB) return;
  if (imageProxyFetchLogTableInitPromise) {
    await imageProxyFetchLogTableInitPromise;
    return;
  }

  imageProxyFetchLogTableInitPromise = (async () => {
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS image_proxy_fetch_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        proxy_url TEXT NOT NULL,
        request_method TEXT NOT NULL,
        image_id TEXT,
        img_size TEXT,
        asset_source TEXT,
        cache_status TEXT,
        requester_class TEXT,
        bot_name TEXT,
        cf_verified_bot INTEGER NOT NULL DEFAULT 0,
        cf_asn INTEGER,
        country TEXT,
        upstream_url TEXT,
        upstream_final_url TEXT,
        upstream_status INTEGER,
        final_status INTEGER,
        referrer TEXT
      )`
    ).run();

    await env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS idx_image_proxy_fetch_log_created_at
        ON image_proxy_fetch_log (created_at)`
    ).run();

    await env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS idx_image_proxy_fetch_log_image_created
        ON image_proxy_fetch_log (image_id, created_at)`
    ).run();

    await env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS idx_image_proxy_fetch_log_requester_created
        ON image_proxy_fetch_log (requester_class, created_at)`
    ).run();
  })();

  try {
    await imageProxyFetchLogTableInitPromise;
  } catch (e) {
    imageProxyFetchLogTableInitPromise = null;
    throw e;
  }
}

function getImageProxyRequesterInfo(request, uaRaw = '') {
  const ua = String(uaRaw || '');
  const botName = getVerifiedBotName(ua) || null;
  const cfVerifiedBot = Boolean(request?.cf?.botManagement?.verifiedBot);
  const cfAsn = Number(request?.cf?.asn || 0) || null;

  let requesterClass = 'generic';
  if (cfVerifiedBot && botName) {
    requesterClass = `verified:${botName}`;
  } else if (cfVerifiedBot) {
    requesterClass = 'verified:unknown';
  } else if (botName) {
    requesterClass = botName;
  } else if (cfAsn && MICROSOFT_BOT_ASNS.has(cfAsn)) {
    requesterClass = 'microsoft_asn';
  }

  return {
    requesterClass,
    botName,
    cfVerifiedBot: cfVerifiedBot ? 1 : 0,
    cfAsn,
    country: request?.cf?.country || null,
  };
}

function shouldLogImageProxyFetch({ requesterInfo, upstreamStatus, finalStatus }) {
  if (!requesterInfo) {
    return Number(finalStatus || 0) >= 400 || Number(upstreamStatus || 0) >= 300;
  }

  if (requesterInfo.requesterClass !== 'generic') {
    return true;
  }

  if (Number(finalStatus || 0) >= 400) {
    return true;
  }

  if (Number(upstreamStatus || 0) >= 300) {
    return true;
  }

  return false;
}

async function logImageProxyFetch(env, payload) {
  if (!env?.DB || !payload) return;

  try {
    await ensureImageProxyFetchLogTable(env);
    await env.DB.prepare(
      `INSERT INTO image_proxy_fetch_log (
        proxy_url,
        request_method,
        image_id,
        img_size,
        asset_source,
        cache_status,
        requester_class,
        bot_name,
        cf_verified_bot,
        cf_asn,
        country,
        upstream_url,
        upstream_final_url,
        upstream_status,
        final_status,
        referrer
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      payload.proxyUrl,
      payload.requestMethod,
      payload.imageId,
      payload.imgSize,
      payload.assetSource,
      payload.cacheStatus,
      payload.requesterClass,
      payload.botName,
      payload.cfVerifiedBot,
      payload.cfAsn,
      payload.country,
      payload.upstreamUrl,
      payload.upstreamFinalUrl,
      payload.upstreamStatus,
      payload.finalStatus,
      payload.referrer
    ).run();
  } catch (e) {
    console.error('Image proxy fetch logging error:', e);
  }
}

function queueImageProxyFetchLog(ctx, env, request, payload) {
  if (!env?.DB || !ctx?.waitUntil) return;
  if (!shouldPersistAnalyticsEvent(request, 'image_proxy_fetch')) return;

  const requesterInfo = payload.requesterInfo || getImageProxyRequesterInfo(request, request?.headers?.get('User-Agent') || '');
  if (!shouldLogImageProxyFetch({
    requesterInfo,
    upstreamStatus: payload.upstreamStatus,
    finalStatus: payload.finalStatus,
  })) {
    return;
  }

  const requestUrl = new URL(request.url);
  ctx.waitUntil(logImageProxyFetch(env, {
    proxyUrl: `${requestUrl.pathname}${requestUrl.search}`,
    requestMethod: request.method,
    imageId: payload.imageId || null,
    imgSize: payload.imgSize || null,
    assetSource: payload.assetSource || null,
    cacheStatus: payload.cacheStatus || null,
    requesterClass: requesterInfo.requesterClass,
    botName: requesterInfo.botName,
    cfVerifiedBot: requesterInfo.cfVerifiedBot,
    cfAsn: requesterInfo.cfAsn,
    country: requesterInfo.country,
    upstreamUrl: payload.upstreamUrl || null,
    upstreamFinalUrl: payload.upstreamFinalUrl || null,
    upstreamStatus: payload.upstreamStatus ?? null,
    finalStatus: payload.finalStatus ?? null,
    referrer: request.headers.get('Referer') || null,
  }));
}

async function getRuntimeFlagEnabled(env, key, defaultEnabled = true) {
  if (!env?.DB) return defaultEnabled;
  try {
    const row = await env.DB.prepare(
      "SELECT flag_value FROM runtime_flags WHERE flag_key = ? LIMIT 1"
    ).bind(key).first();
    return !row || String(row.flag_value || (defaultEnabled ? "1" : "0")) !== "0";
  } catch (_e) {
    return defaultEnabled;
  }
}

async function getBotIntelEnabled(env) {
  if (!env?.DB) return true;
  const now = Date.now();
  if (now - botIntelEnabledCacheTime < BLOCKED_IP_CACHE_TTL) {
    return botIntelEnabledCache;
  }
  try {
    const row = await env.DB.prepare(
      "SELECT flag_value FROM runtime_flags WHERE flag_key = 'bot_intel_enabled' LIMIT 1"
    ).first();
    botIntelEnabledCache = !row || String(row.flag_value || "1") !== "0";
    botIntelEnabledCacheTime = now;
    return botIntelEnabledCache;
  } catch (_e) {
    // Fail open to current behavior if runtime_flags is unavailable.
    return true;
  }
}

async function getBotBlockEnabled(env) {
  if (!env?.DB) return true;
  const now = Date.now();
  if (now - botBlockEnabledCacheTime < BLOCKED_IP_CACHE_TTL) {
    return botBlockEnabledCache;
  }
  botBlockEnabledCache = await getRuntimeFlagEnabled(env, 'bot_block_enabled', true);
  botBlockEnabledCacheTime = now;
  return botBlockEnabledCache;
}

async function getBotFrictionEnabled(env) {
  if (!env?.DB) return true;
  const now = Date.now();
  if (now - botFrictionEnabledCacheTime < BLOCKED_IP_CACHE_TTL) {
    return botFrictionEnabledCache;
  }
  botFrictionEnabledCache = await getRuntimeFlagEnabled(env, 'bot_friction_enabled', true);
  botFrictionEnabledCacheTime = now;
  return botFrictionEnabledCache;
}

async function loadBlockedIps(env) {
  if (!env?.DB) return;
  const now = Date.now();
  if (now - blockedIpCacheTime < BLOCKED_IP_CACHE_TTL) return;
  try {
    const rows = await env.DB.prepare(
      'SELECT ip_hash FROM blocked_ips WHERE is_active = 1'
    ).all();
    blockedIpCache = new Set((rows.results || []).map(r => r.ip_hash));
    blockedIpCacheTime = now;
  } catch (e) {
    console.error('Load blocked IPs error:', e);
    // Keep stale cache rather than clearing
  }
}

/**
 * Check if IP is blocked — uses in-memory Set (loaded from D1 every 60s).
 * Zero D1 cost for the vast majority of /img/ requests.
 */
async function isIPBlocked(env, ipHash) {
  if (!env?.DB) return false;
  const botIntelEnabled = await getBotIntelEnabled(env);
  const botBlockEnabled = await getBotBlockEnabled(env);
  if (!botIntelEnabled || !botBlockEnabled) return false;
  await loadBlockedIps(env);
  return blockedIpCache.has(ipHash);
}

const ALWAYS_ALLOWED = [
  "/sitemap.xml",
  "/robots.txt",
  "/e05ffc8ff8004372b01c0e153ba16b44.txt" // IndexNow key
];

const LEGACY_SMART_404_GALLERY_ALIASES = new Map([
  [
    '/galleries/painterly-fine-art-photography/facing-history/western-cowboy-portraits/na-color',
    '/galleries/painterly-fine-art-photography/facing-history/wild-west/native-americans/na-color'
  ]
]);

function normalizeGalleryPathForSmart404(pathname) {
  const lower = String(pathname || '').toLowerCase();
  return LEGACY_SMART_404_GALLERY_ALIASES.get(lower) || lower;
}

// --------------------
// EDGE + IN-MEM JSON CACHES
// --------------------
let manifestCache = null;
let manifestCacheTime = 0;

let imageIdMapCache = null;
let imageIdMapCacheTime = 0;

// Derived caches
let knownGallerySetCache = null;
let knownGallerySetCacheTime = 0;

async function fetchJSONWithCache(ctx, url, memGet, memSet) {
  const now = Date.now();

  // in-memory cache
  const mem = memGet();
  const hasMemData = Boolean(mem?.data);
  const isMemFresh = hasMemData && (now - mem.time < MANIFEST_CACHE_TTL * 1000);
  if (isMemFresh) return mem.data;

  // Keep stale memory data as a safety net.
  // Rationale: transient failures fetching/parsing JSON during deploy/cold cache
  // should not cause mass 404/410/500 signals to crawlers.
  const staleMemData = hasMemData ? mem.data : null;

  try {
    // edge cache
    const cache = caches.default;
    const cacheKey = new Request(url);
    let response = await cache.match(cacheKey);

    if (!response) {
      response = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "K4-Image-Proxy-Worker/1.0"
        }
      });

      if (!response.ok) {
        throw new Error(`JSON fetch failed (${url}): ${response.status}`);
      }

      const responseToCache = new Response(response.clone().body, {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": `public, max-age=${MANIFEST_CACHE_TTL}`
        }
      });

      ctx.waitUntil(cache.put(cacheKey, responseToCache));
    }

    const json = await response.json();
    memSet(json, now);
    return json;
  } catch (err) {
    if (staleMemData) {
      console.error('JSON cache fallback (stale mem):', url, err?.message || err);
      return staleMemData;
    }
    throw err;
  }
}

function getManifest(ctx) {
  return fetchJSONWithCache(
    ctx,
    MANIFEST_URL,
    () => ({ data: manifestCache, time: manifestCacheTime }),
    (data, time) => { manifestCache = data; manifestCacheTime = time; }
  );
}

function getImageIdMap(ctx) {
  return fetchJSONWithCache(
    ctx,
    IMAGE_ID_MAP_URL,
    () => ({ data: imageIdMapCache, time: imageIdMapCacheTime }),
    (data, time) => { imageIdMapCache = data; imageIdMapCacheTime = time; }
  );
}

function getKnownGallerySetFromImageIdMap(imageIdMap) {
  if (!imageIdMap || typeof imageIdMap !== 'object') return new Set();
  // Rebuild only when the underlying imageIdMap cache refreshes.
  if (knownGallerySetCache && knownGallerySetCacheTime === imageIdMapCacheTime) {
    return knownGallerySetCache;
  }

  const set = new Set();
  for (const paths of Object.values(imageIdMap)) {
    const pathArray = Array.isArray(paths) ? paths : [paths];
    for (const p of pathArray) {
      if (!p) continue;
      set.add(String(p).toLowerCase());
    }
  }
  knownGallerySetCache = set;
  knownGallerySetCacheTime = imageIdMapCacheTime;
  return set;
}

// --------------------
// /img ROUTE RESOLUTION
// --------------------
const ASSET_SOURCE_PREFIXES = new Set(['OG', 'TW', 'PN', 'SD']);

function parseImageRoute(pathname) {
  // Supports legacy size URLs and semantic JPG filenames:
  // /img/i-xxxxx/l.jpg
  // /img/i-xxxxx/slugified-title-gallery-phrase.jpg
  // /img/i-xxxxx/s/slugified-title-gallery-phrase.jpg
  // /img/i-xxxxx/m/slugified-title-gallery-phrase.jpg
  const semanticSizedMatch = pathname.match(/^\/img\/((?:OG|TW|PN|SD)-)?(i-[a-zA-Z0-9-]+)\/(s|m)\/([^/?#]+\.(?:jpe?g|webp))\/?$/i);
  const legacyOrDefaultMatch = semanticSizedMatch
    ? null
    : pathname.match(/^\/img\/((?:OG|TW|PN|SD)-)?(i-[a-zA-Z0-9-]+)\/([^/?#]+)\/?$/i);
  const match = semanticSizedMatch || legacyOrDefaultMatch;
  if (!match) return null;

  const rawPrefix = match[1] || null;
  const canonicalImageId = match[2];
  const explicitSemanticSize = semanticSizedMatch ? match[3].toLowerCase() : null;
  const routeTail = semanticSizedMatch ? (match[4] || '') : (match[3] || '');
  const sizeMatch = explicitSemanticSize ? null : routeTail.match(/^(s|m|l|xl|src|x2)(?:\.(?:jpe?g|webp))?$/i);
  const semanticMatch = routeTail.match(/^[a-z0-9][a-z0-9-]*\.(?:jpe?g|webp)$/i);
  if (!sizeMatch && !semanticMatch) return null;
  const size = explicitSemanticSize || (sizeMatch ? sizeMatch[1].toLowerCase() : 'l');

  const prefix = rawPrefix ? String(rawPrefix).replace('-', '').toUpperCase() : null;
  if (prefix && !ASSET_SOURCE_PREFIXES.has(prefix)) return null;

  const imageId = prefix ? `${prefix}-${canonicalImageId}` : canonicalImageId;
  const assetSource = prefix ? prefix.toLowerCase() : null;

  const semanticSlug = semanticMatch ? routeTail : null;
  return { imageId, canonicalImageId, size, assetSource, semanticSlug, format: /\.webp$/i.test(routeTail) ? 'webp' : 'jpg' };
}

function rewriteLegacyProxyToImgRequest(request) {
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/proxy\/((?:OG|TW|PN|SD)-)?(i-[a-zA-Z0-9-]+)\.(?:jpe?g|png|webp|gif|avif)\/?$/i);
  if (!match) return null;
  const rawPrefix = match[1] || null;
  const canonicalImageId = match[2];

  const prefix = rawPrefix ? String(rawPrefix).replace('-', '').toUpperCase() : null;
  if (prefix && !ASSET_SOURCE_PREFIXES.has(prefix)) return null;

  const imageId = prefix ? `${prefix}-${canonicalImageId}` : canonicalImageId;

  url.pathname = `/img/${imageId}/l.jpg`;
  return new Request(url.toString(), request);
}

function resolveImageUrl(manifest, imageId, requestedSize) {
  const imageData = manifest[imageId];
  if (!imageData) return null;

  const fallbackChain = SIZE_FALLBACK[requestedSize] || SIZE_FALLBACK.m;
  for (const size of fallbackChain) {
    if (imageData[size]) return imageData[size];
  }
  return null;
}

function resolveSmugMugOriginUrl(value) {
  if (!value || typeof value !== "string") return null;
  if (/^https:\/\/photos\.smugmug\.com/i.test(value)) return value;
  if (value.startsWith("/")) return `${SMUGMUG_ORIGIN}${value}`;
  return null;
}

function resolveImageUrls(manifest, imageId, requestedSize) {
  const imageData = manifest[imageId];
  if (!imageData) return [];

  const fallbackChain = SIZE_FALLBACK[requestedSize] || SIZE_FALLBACK.m;
  const seen = new Set();
  const urls = [];

  for (const size of fallbackChain) {
    const candidate = imageData[size];
    if (!candidate) continue;
    const originUrl = resolveSmugMugOriginUrl(candidate);
    if (!originUrl || seen.has(originUrl)) continue;
    seen.add(originUrl);
    urls.push(originUrl);
  }

  return urls;
}

async function proxyImage(smugMugUrl, request, size = null, options = {}) {
  const imageResponse = await fetch(smugMugUrl, {
    // Search preview systems sometimes probe images with HEAD. Fetch the same
    // upstream object as GET so HEAD inherits the stable image path and cache.
    method: 'GET',
    headers: {
      // Keep /img/*.jpg deterministic and Merchant Center-safe. Forwarding the
      // requester Accept header allows SmugMug to return WebP behind JPG URLs.
      Accept: UPSTREAM_IMAGE_ACCEPT,
      "User-Agent": "K4-Image-Proxy-Worker/1.0",
      ...(options.fresh && { 'Cache-Control': 'no-cache' }),
      ...(request.headers.get("Referer") && { Referer: request.headers.get("Referer") })
    },
    // Cache at CF edge for 1 year regardless of SmugMug's cache headers
    cf: {
      cacheTtl: options.fresh ? 0 : 31536000,
      cacheEverything: !options.fresh
    }
  });

  const upstreamMeta = {
    upstreamUrl: smugMugUrl,
    upstreamFinalUrl: imageResponse.url || smugMugUrl,
    upstreamStatus: imageResponse.status,
  };

  if (!imageResponse.ok) {
    return {
      response: new Response("Image not found", {
        status: imageResponse.status,
        headers: { "Cache-Control": "no-store" }
      }),
      meta: upstreamMeta,
    };
  }

  // IMPORTANT: No UA-based behavior here. Same URL => same bytes.
  const headers = {
    "Content-Type": imageResponse.headers.get("Content-Type") || "image/jpeg",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Robots-Tag": "noai, noimageai",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "X-Proxy-Origin": "k4studios"
  };

  // XL assets should not be indexed directly by search engines.
  if (['xl','src','x2'].includes(size)) {
    headers["X-Robots-Tag"] = "noindex, noimageindex, noai, noimageai";
  }

  // Keep the canonical image asset crawlable while retaining AI opt-out signals.

  return {
    response: new Response(imageResponse.body, { status: 200, headers }),
    meta: upstreamMeta,
  };
}

function adaptImageResponseForRequestMethod(response, request, browserProof=null, browserCacheEnabled=false) {
  if(browserCacheEnabled&&browserProof&&response.status===200)return preparedBrowserResponse(response,request,browserProof);
  if (response.headers.has('X-K4-Revision') || new URL(request.url).searchParams.has('__k4delivery')) {
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    if (response.status === 200 && headers.get('ETag') && request.headers.get('If-None-Match') === headers.get('ETag')) return new Response(null, { status: 304, headers });
    return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
  }
  if (request.method !== 'HEAD') return response;

  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers
  });
}

async function proxyImageWithFallback(smugMugUrls, request, size = null, options = {}) {
  if (!Array.isArray(smugMugUrls) || smugMugUrls.length === 0) {
    return {
      response: new Response("Image not found", {
        status: 404,
        headers: { "Cache-Control": "no-store" }
      }),
      meta: {
        upstreamUrl: null,
        upstreamFinalUrl: null,
        upstreamStatus: null,
      },
    };
  }

  let lastNotOk = null;
  let lastMeta = {
    upstreamUrl: null,
    upstreamFinalUrl: null,
    upstreamStatus: null,
  };
  for (const url of smugMugUrls) {
    try {
      const { response, meta } = await proxyImage(url, request, size, options);
      if (response.status === 200) {
        return { response, meta };
      }
      lastNotOk = response;
      lastMeta = meta;
      if (response.status >= 500) {
        return { response, meta };
      }
    } catch (e) {
      console.error('Upstream fallback fetch error:', e);
    }
  }

  return {
    response: lastNotOk || new Response("Image not found", {
      status: 404,
      headers: { "Cache-Control": "no-store" }
    }),
    meta: lastMeta,
  };
}

// --------------------
// GHOST IMAGE FALLBACK
// --------------------
// i-k4studios is a placeholder/ghost image in every gallery database.
// It's used for state management but should never display.
// Return a 1x1 transparent pixel instead of 404.
const GHOST_IMAGE_ID = "i-k4studios";
const TRANSPARENT_PIXEL_GIF = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
  0x01, 0x00, 0x01, 0x00, // 1x1
  0x80, 0x00, 0x00, // Global color table flag
  0xff, 0xff, 0xff, // White
  0x00, 0x00, 0x00, // Black (transparent)
  0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, // Graphic control extension (transparency)
  0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, // Image descriptor
  0x02, 0x02, 0x44, 0x01, 0x00, // Image data
  0x3b // GIF trailer
]);

function looksLikeBrowser(request) {
  try {
    const ua = request.headers.get('user-agent') || '';
    const accept = request.headers.get('accept') || '';
    const secFetchMode = request.headers.get('sec-fetch-mode') || '';
    const secFetchSite = request.headers.get('sec-fetch-site') || '';

    // Not perfect, but good enough to separate real browsers from aiohttp/curl/wget/etc.
    const hasMozilla = /mozilla\//i.test(ua);
    const wantsHtml = /text\/html/i.test(accept);
    const hasFetchHints = Boolean(secFetchMode) || Boolean(secFetchSite);
    return (hasMozilla && wantsHtml) || (wantsHtml && hasFetchHints);
  } catch {
    return false;
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getFrictionTestOverride(request, env) {
  try {
    const secret = env?.K4_FRICTION_TEST_TOKEN;
    if (!secret) return null;

    const token = request.headers.get('X-K4-Friction-Test') || '';
    if (!token || token !== secret) return null;

    const url = new URL(request.url);
    const asnStr = url.searchParams.get('k4friction_asn');
    if (!asnStr) return null;
    const asn = Number(asnStr);
    if (!Number.isFinite(asn) || asn <= 0) return null;

    const debug = url.searchParams.get('k4friction_debug') === '1';
    return { asn, debug };
  } catch {
    return null;
  }
}

function withFrictionDebugHeaders(response, debugInfo) {
  if (!debugInfo?.enabled) return response;
  try {
    const headers = new Headers(response.headers);
    headers.set(
      'X-K4-Friction-Debug',
      `enabled=1; asn=${debugInfo.asn ?? ''}; bypass=${debugInfo.discoveryBypass ? 1 : 0}; suspect=${debugInfo.suspect ? 1 : 0}; unique=${debugInfo.uniquePerMinute ?? ''}; delayMs=${debugInfo.delayMs ?? ''}; action=${debugInfo.action ?? ''}`
    );
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  } catch {
    return response;
  }
}

function ensureNoAIHeaders(response, forceNoIndex = false) {
  try {
    if (!response) return response;
    const existing = String(response.headers?.get?.('X-Robots-Tag') || '');
    const tokens = existing
      .split(',')
      .map(t => t.trim().toLowerCase())
      .filter(Boolean);
    // Keep noindex/noimageindex when already present (e.g., XL images),
    // but strip nofollow to avoid crawl graph confusion.
    const filtered = tokens.filter(t => t !== 'nofollow');
    const hasNoAi = filtered.includes('noai');
    const hasNoImageAi = filtered.includes('noimageai');
    const hasNoIndex = filtered.includes('noindex');
    const hasNoImageIndex = filtered.includes('noimageindex');

    if (hasNoAi && hasNoImageAi && (!forceNoIndex || (hasNoIndex && hasNoImageIndex)) && filtered.length === tokens.length) {
      return response;
    }

    const normalized = [...filtered];
    if (forceNoIndex && !hasNoIndex) normalized.push('noindex');
    if (forceNoIndex && !hasNoImageIndex) normalized.push('noimageindex');
    if (!hasNoAi) normalized.push('noai');
    if (!hasNoImageAi) normalized.push('noimageai');

    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', normalized.join(', '));
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  } catch {
    return response;
  }
}

function hasK4SessionCookies(request) {
  const cookieHeader = request.headers.get('Cookie') || '';
  return /(?:^|;)\s*k4_vid=/.test(cookieHeader) || /(?:^|;)\s*k4_sid=/.test(cookieHeader);
}

function getFetchHints(request) {
  try {
    const secFetchSite = (request.headers.get('Sec-Fetch-Site') || request.headers.get('sec-fetch-site') || '').toLowerCase();
    const secFetchDest = (request.headers.get('Sec-Fetch-Dest') || request.headers.get('sec-fetch-dest') || '').toLowerCase();
    const secFetchMode = (request.headers.get('Sec-Fetch-Mode') || request.headers.get('sec-fetch-mode') || '').toLowerCase();
    return { secFetchSite, secFetchDest, secFetchMode };
  } catch {
    return { secFetchSite: '', secFetchDest: '', secFetchMode: '' };
  }
}

function isDiscoveryBotUA(uaRaw) {
  // Explicit allowlist for discovery and preview ecosystems.
  // Do NOT include AI crawlers here.
  const ua = String(uaRaw || '');
  return /(googlebot|google-inspectiontool|googleother|apis-google|adsbot-google|googlebot-image|bingbot|bingpreview|msnbot|bingimagesbot|adidxbot|applebot|duckduckbot|yandex|baiduspider|slurp|petalbot|ahrefsbot|ahrefssiteaudit|semrushbot|facebookexternalhit|facebot|twitterbot|pinterestbot|linkedinbot|slackbot|discordbot|telegrambot)/i.test(ua);
}

function isCleanHtmlCrawlerUA(uaRaw) {
  const ua = String(uaRaw || '');
  return /(perplexity|oai-search|bingbot|bingpreview|msnbot)/i.test(ua);
}

function isImageQualityBypassUA(uaRaw) {
  const ua = String(uaRaw || '');
  // Bing image crawlers have historically used fragile prefetch/image-quality paths.
  // This UA bypass is intentionally broader than Google's, but verifiedBot remains
  // the only unconditional trust signal.
  return /(bingbot|bingpreview|msnbot|bingimagesbot|adidxbot)/i.test(ua);
}

function shouldBypassImageControls(env, request, uaRaw) {
  if (String(env?.IMAGE_VERIFIED_BOT_BYPASS || '').toLowerCase() === 'false') {
    return false;
  }

  if (request?.cf?.botManagement?.verifiedBot) {
    return isDiscoveryBotUA(uaRaw);
  }

  return isImageQualityBypassUA(uaRaw);
}

function getSuspicionFlags({ request, asn, ua }) {
  // Behavior-based: protect large image fetches from suspicious direct access
  // without changing the bytes returned for a given /img URL.
  const referer = request.headers.get('Referer') || request.headers.get('referer') || '';
  const noReferrer = !referer;
  const noSession = !hasK4SessionCookies(request);
  const browserLike = looksLikeBrowser(request);
  const safeDiscoveryCrawler = isDiscoveryBotUA(ua) || isImageQualityBypassUA(ua);
  const suspiciousUA = !safeDiscoveryCrawler && (/\b(perplexity|oai-search|gptbot|claudebot|claude-web|bytespider|diffbot|imagesiftbot|scrapy)\b/i.test(ua) || (/(bot|crawler|spider)/i.test(ua) && !browserLike));

  const hostingASNs = new Set([
    14618, // Amazon.com, Inc. (AWS) — common origin for bulk bots/scrapers
    24940, // Hetzner
    209366, // Semrush (crawler infrastructure)
    16276  // OVH
  ]);

  const hostingASN = hostingASNs.has(Number(asn || 0));
  const isCacheWarmer = String(ua || '').toLowerCase().includes('k4-cache-warmer');

  return {
    noReferrer,
    noSession,
    suspiciousUA,
    hostingASN,
    suspect: !isCacheWarmer && (
      suspiciousUA ||
      (noReferrer && noSession && !browserLike) ||
      (noReferrer && noSession && hostingASN)
    )
  };
}

async function getAndMarkUniqueImagesPerMinute(ctx, { ipHash, canonicalImageId }) {
  // Best-effort edge-cache counter (no DO/KV required).
  // Tracks unique images per minute per ip_hash.
  // Not perfectly atomic, but sufficient for selective friction.
  const cache = caches.default;
  const minuteBucket = Math.floor(Date.now() / 60000);
  const safeIp = encodeURIComponent(String(ipHash || 'noip'));
  const safeId = encodeURIComponent(String(canonicalImageId || 'noid'));
  const base = `https://k4ratelimit.local/img/${minuteBucket}/${safeIp}`;

  const markerReq = new Request(`${base}/u/${safeId}`);
  const counterReq = new Request(`${base}/count`);

  let isNewUnique = false;
  try {
    const markerHit = await cache.match(markerReq);
    if (!markerHit) {
      isNewUnique = true;
      ctx.waitUntil(
        cache.put(
          markerReq,
          new Response('1', {
            headers: { 'Cache-Control': 'public, max-age=70' }
          })
        )
      );
    }
  } catch (e) {
    console.error('Rate-limit marker error:', e);
  }

  let count = 0;
  try {
    const existing = await cache.match(counterReq);
    if (existing) {
      count = parseInt(await existing.text(), 10) || 0;
    }

    if (isNewUnique) {
      count = count + 1;
      ctx.waitUntil(
        cache.put(
          counterReq,
          new Response(String(count), {
            headers: { 'Cache-Control': 'public, max-age=70' }
          })
        )
      );
    }
  } catch (e) {
    console.error('Rate-limit counter error:', e);
  }

  return { uniquePerMinute: count, isNewUnique };
}

function getRapidImageTraversalDecision(request, route, ipHash, visitorId, cfVerifiedBot) {
  if (!ipHash || !route?.canonicalImageId) return { action: 'allow', distinctCount: 0, retryAfter: 0 };
  if (cfVerifiedBot) return { action: 'allow', distinctCount: 0, retryAfter: 0 };
  if (request.method !== 'GET') return { action: 'allow', distinctCount: 0, retryAfter: 0 };
  if (String(route.size || '').toLowerCase() !== 'l') return { action: 'allow', distinctCount: 0, retryAfter: 0 };
  if (visitorId) return { action: 'allow', distinctCount: 0, retryAfter: 0 };

  const referer = request.headers.get('Referer') || '';
  let refererUrl = null;
  try {
    refererUrl = referer ? new URL(referer) : null;
  } catch {
    refererUrl = null;
  }

  const refererHost = (refererUrl?.hostname || '').toLowerCase();
  const refererPath = refererUrl?.pathname || '';
  const isInternalImageReferer =
    refererHost.endsWith('k4studios.com') &&
    /\/(Galleries|Other)\/.*\/[iI]-[a-zA-Z0-9-]+\/?$/.test(refererPath);

  if (!isInternalImageReferer) return { action: 'allow', distinctCount: 0, retryAfter: 0 };

  const now = Date.now();
  let state = rapidImageTraversalState.get(ipHash);
  if (!state) {
    state = {
      windowStart: now,
      blockedUntil: 0,
      images: new Set()
    };
  }

  if (state.blockedUntil && now < state.blockedUntil) {
    const retryAfter = Math.max(1, Math.ceil((state.blockedUntil - now) / 1000));
    rapidImageTraversalState.set(ipHash, state);
    return { action: 'block', distinctCount: state.images.size, retryAfter };
  }

  if (now - state.windowStart > RAPID_IMAGE_WINDOW_MS) {
    state.windowStart = now;
    state.images = new Set();
    state.blockedUntil = 0;
  }

  state.images.add(route.canonicalImageId);
  const distinctCount = state.images.size;

  if (distinctCount >= RAPID_IMAGE_HARD_THRESHOLD) {
    state.blockedUntil = now + RAPID_IMAGE_BLOCK_MS;
    rapidImageTraversalState.set(ipHash, state);
    return { action: 'block', distinctCount, retryAfter: Math.ceil(RAPID_IMAGE_BLOCK_MS / 1000) };
  }

  rapidImageTraversalState.set(ipHash, state);

  // Periodic, bounded pruning so the map can't grow forever.
  if (rapidImageTraversalState.size > RAPID_IMAGE_STATE_MAX) {
    const cutoff = now - Math.max(RAPID_IMAGE_WINDOW_MS, RAPID_IMAGE_BLOCK_MS);
    for (const [key, value] of rapidImageTraversalState.entries()) {
      const lastRelevant = Math.max(Number(value.windowStart || 0), Number(value.blockedUntil || 0));
      if (lastRelevant < cutoff) rapidImageTraversalState.delete(key);
    }
  }

  if (distinctCount >= RAPID_IMAGE_SOFT_THRESHOLD) {
    return { action: 'delay', distinctCount, retryAfter: 0 };
  }

  return { action: 'allow', distinctCount, retryAfter: 0 };
}

async function handleImageRequest(request, ctx, env) {
  const url = new URL(request.url);
  const route = parseImageRoute(url.pathname);

  if (route && ((route.format === 'webp' && env?.IMAGE_R2_ENABLED !== 'true') || (route.size === 'x2' && env?.IMAGE_R2_X2_ENABLED !== 'true'))) {
    return new Response('Image format or size not enabled', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  if (!route) {
    return new Response("Invalid image route", {
      status: 400,
      headers: { "Cache-Control": "no-store" }
    });
  }

  const ua = request.headers.get('User-Agent') || '';
  const requesterInfo = getImageProxyRequesterInfo(request, ua);

  // Legacy attribution-prefixed image URLs should not remain indexable alternatives.
  // Force a single dominant image URL shape.
  if (route.assetSource) {
    const canonicalPath = `/img/${route.canonicalImageId}/${route.size}.jpg`;
    queueImageProxyFetchLog(ctx, env, request, {
      requesterInfo,
      imageId: route.canonicalImageId,
      imgSize: route.size,
      assetSource: route.assetSource,
      cacheStatus: 'asset-prefix-redirect',
      finalStatus: 301,
    });
    return new Response(null, {
      status: 301,
      headers: {
        Location: canonicalPath,
        "Cache-Control": "public, max-age=86400"
      }
    });
  }

  // Ghost image fallback - return transparent pixel instead of 404
  if (route.canonicalImageId === GHOST_IMAGE_ID) {
    queueImageProxyFetchLog(ctx, env, request, {
      requesterInfo,
      imageId: route.canonicalImageId,
      imgSize: route.size,
      assetSource: route.assetSource,
      cacheStatus: 'ghost',
      finalStatus: 200,
    });
    return new Response(TRANSPARENT_PIXEL_GIF, {
      status: 200,
      headers: {
        "Content-Type": "image/gif",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Robots-Tag": "noindex, nofollow, noimageindex, noai, noimageai",
        "X-Ghost-Image": "true"
      }
    });
  }

  // Check for dynamically blocked IPs (from blocked_ips table)
  // NOTE: Throttle delay removed — it was adding 500ms+ to every image and
  // the 2 D1 queries per /img request (—30 images/page = 60 queries) was
  // adding latency for ALL visitors including search engine crawlers.
  // Blocking is hardcoded in BLOCKED_IP_PREFIXES for confirmed bad actors.
  // The blocked_ips table check is kept for manual emergency blocks only.
  const ip = request.headers.get("CF-Connecting-IP") || 
             request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim();
  const ipHash = hashIP(ip);
  const visitorIdFromCookie = getVisitorIdFromRequest(request);

  const cfVerifiedBot = Boolean(request.cf?.botManagement?.verifiedBot);
  const bypassImageControls = shouldBypassImageControls(env, request, ua);
  const botIntelEnabled = await getBotIntelEnabled(env);
  const botFrictionEnabled = await getBotFrictionEnabled(env);
  
  if (env?.DB && ipHash && !bypassImageControls) {
    try {
      const isBlocked = await isIPBlocked(env, ipHash);
      if (isBlocked) {
        // Return 403 for blocked IPs - they get nothing
        queueImageProxyFetchLog(ctx, env, request, {
          requesterInfo,
          imageId: route.canonicalImageId,
          imgSize: route.size,
          assetSource: route.assetSource,
          cacheStatus: 'blocked',
          finalStatus: 403,
        });
        return new Response("Blocked", {
          status: 403,
          headers: { "Cache-Control": "no-store" }
        });
      }
    } catch (e) {
      // Fail open - don't break images on DB errors
      console.error('Bot check error:', e);
    }
  }

  // Canonicalize request URL for caching + manifest lookup.
  // This prevents cache fragmentation when the same underlying image is requested with
  // different attribution prefixes (OG/TW/PN/SD).
  const canonicalUrl = new URL(request.url);
  canonicalUrl.pathname = `/img/${route.canonicalImageId}/${route.size}.${route.format}`;
  canonicalUrl.searchParams.set("__k4v", IMAGE_CACHE_KEY_VERSION);
  let canonicalRequest = new Request(canonicalUrl.toString(), {
    method: 'GET',
    headers: request.headers
  });

  // Phase 1 Asset Protection: selective friction for suspected bulk harvesting.
  // Runs BEFORE cache lookup (so scraping isn't free) while preserving canonical cache keys.
  const frictionTest = getFrictionTestOverride(request, env);
  const frictionDebug = {
    enabled: Boolean(frictionTest?.debug),
    asn: frictionTest?.asn ?? request.cf?.asn,
    discoveryBypass: bypassImageControls,
    botIntelEnabled,
    botFrictionEnabled,
    suspect: false,
    uniquePerMinute: null,
    rapidDistinctImages: null,
    delayMs: null,
    action: 'none'
  };
  try {
    if (request.method === 'GET') {
      const rapidTraversal = getRapidImageTraversalDecision(
        request,
        route,
        ipHash,
        visitorIdFromCookie,
        cfVerifiedBot
      );
      frictionDebug.rapidDistinctImages = rapidTraversal.distinctCount;
      if (rapidTraversal.action === 'block') {
        frictionDebug.action = 'rapid-block';
        queueImageProxyFetchLog(ctx, env, request, {
          requesterInfo,
          imageId: route.canonicalImageId,
          imgSize: route.size,
          assetSource: route.assetSource,
          cacheStatus: 'rapid-traversal-block',
          upstreamStatus: 429,
          finalStatus: 429,
        });
        return new Response('Too Many Requests', {
          status: 429,
          headers: {
            'Cache-Control': 'no-store',
            'Retry-After': String(rapidTraversal.retryAfter || 60),
            'X-Proxy-Origin': 'k4studios',
            'X-K4-Block-Reason': 'rapid-image-traversal',
            'X-K4-Bot-Verified': String(cfVerifiedBot)
          }
        });
      }
      if (rapidTraversal.action === 'delay') {
        frictionDebug.action = 'rapid-delay';
        frictionDebug.delayMs = RAPID_IMAGE_DELAY_MS;
        await sleep(RAPID_IMAGE_DELAY_MS);
      }

      const discoveryBypass = bypassImageControls;
      const effectiveAsn = frictionTest?.asn ?? request.cf?.asn;
      const flags = getSuspicionFlags({ request, asn: effectiveAsn, ua });
      const protectSizes = new Set(['l', 'xl', 'src', 'x2']);
      const shouldProtectSize = protectSizes.has(String(route.size || '').toLowerCase());

      frictionDebug.discoveryBypass = discoveryBypass;
      frictionDebug.suspect = Boolean(flags?.suspect);

      if (shouldProtectSize && botIntelEnabled && botFrictionEnabled && !discoveryBypass && flags.suspect) {
        const { uniquePerMinute } = await getAndMarkUniqueImagesPerMinute(ctx, {
          ipHash,
          canonicalImageId: route.canonicalImageId
        });

        frictionDebug.uniquePerMinute = uniquePerMinute;

        // Emit a dashboard-visible metric when we actually apply friction.
        // This is intentionally independent of the Hide Bots toggle.
        const frictionAction = uniquePerMinute >= 40 ? '429' : 'delay';
        frictionDebug.action = frictionAction;
        // Write-budget guardrail:
        // keep milestone/block telemetry but avoid writing one row per frictioned request.
        const shouldLogFrictionEvent =
          frictionAction === '429' ||
          uniquePerMinute === 5 ||
          uniquePerMinute === 10 ||
          uniquePerMinute === 20 ||
          uniquePerMinute === 30 ||
          uniquePerMinute === 40;
        if (env?.DB && shouldLogFrictionEvent && shouldPersistAnalyticsEvent(request, 'harvester_friction')) {
          ctx.waitUntil(
            logArtView(
              env,
              'harvester_friction',
              route.canonicalImageId,
              request,
              null,
              'proxy',
              null,
              route.size,
              'direct',
              1,
              frictionAction,
              route.assetSource
            )
          );
        }

        // Hard stop only at clearly-bulk rates.
        if (uniquePerMinute >= 40) {
          queueImageProxyFetchLog(ctx, env, request, {
            requesterInfo,
            imageId: route.canonicalImageId,
            imgSize: route.size,
            assetSource: route.assetSource,
            cacheStatus: 'friction',
            upstreamStatus: 429,
            finalStatus: 429,
          });
          return new Response('Too Many Requests', {
            status: 429,
            headers: {
              'Cache-Control': 'no-store',
              'Retry-After': '60',
              'X-Proxy-Origin': 'k4studios',
              'X-K4-Block-Reason': 'harvester-friction',
              'X-K4-Bot-Verified': String(cfVerifiedBot),
              'X-K4-Discovery-Bypass': String(discoveryBypass)
            }
          });
        }

        // Progressive delay (SEO-safe, human-safe; makes bulk scraping expensive).
        let delayMs = 650;
        if (uniquePerMinute >= 10) delayMs = 1100;
        if (uniquePerMinute >= 20) delayMs = 1600;

        frictionDebug.delayMs = delayMs;
        await sleep(delayMs);
      }
    }
  } catch (e) {
    // Fail open: never break images due to protection logic.
    console.error('Selective friction error:', e);
  }

  // Resolve an enrolled revision before ANY byte-cache lookup. Disabled by default.
  const r2Delivery = await resolveR2Delivery(request, route, env || {}, ctx);
  if (r2Delivery?.revision) {
    canonicalUrl.searchParams.set('__k4rev', r2Delivery.revision);
    canonicalRequest = new Request(canonicalUrl.toString(), { method: 'GET', headers: request.headers });
  }
  if (r2Delivery?.response && r2Delivery.response.status !== 200) return adaptImageResponseForRequestMethod(r2Delivery.response, request);
  if (route.format === 'webp' && !r2Delivery?.response) return new Response('Current WebP unavailable', { status: 404, headers: { 'Cache-Control': 'no-store' } });

  // Cache lookup must happen on the canonical key.
  // Order: request -> detect prefix -> strip prefix -> canonical id -> cache lookup -> manifest lookup.
  try {
    const cached = r2Delivery?.response || await caches.default.match(canonicalRequest);
    if (cached) {
      let upgraded = ensureNoAIHeaders(cached, ['xl','src','x2'].includes(route.size));

      // Refresh cache with upgraded headers so future hits are clean.
      try {
        if (upgraded && upgraded !== cached && upgraded.status === 200) {
          ctx.waitUntil(caches.default.put(canonicalRequest, upgraded.clone()));
        }
      } catch (e) {
        console.error('Cache refresh error:', e);
      }

      // Log attribution even if bytes are served from cache.
      if (env?.DB) {
        const ua = request.headers.get("User-Agent") || '';
        const uaLower = ua.toLowerCase();
        const isCacheWarmer = uaLower.includes('k4-cache-warmer');
        if (request.method === 'GET' && !isCacheWarmer && route.size === 'l' && shouldPersistAnalyticsEvent(request, 'image_view')) {
          const cookieHeader = request.headers.get('Cookie') || '';
          const vidCookieMatch = cookieHeader.match(/k4_vid=([^;]+)/);
          const visitorId = vidCookieMatch ? vidCookieMatch[1] : null;
          let sessionId = null;
          const sidCookieMatch = cookieHeader.match(/k4_sid=([^;]+)/);
          if (sidCookieMatch) {
            try { sessionId = decodeURIComponent(sidCookieMatch[1]); } catch { sessionId = sidCookieMatch[1]; }
          }

          const referer = request.headers.get('Referer') || '';
          const { secFetchSite } = getFetchHints(request);
          const looksLikeSameSiteSubresource = secFetchSite === 'same-origin' || secFetchSite === 'same-site';
          let refererUrl = null;
          try { refererUrl = referer ? new URL(referer) : null; } catch { refererUrl = null; }
          const refererHost = (refererUrl?.hostname || '').toLowerCase();
          const refererPath = refererUrl?.pathname || '';
          const isInternal =
            refererHost === 'localhost' ||
            refererHost === '127.0.0.1' ||
            refererHost.endsWith('k4studios.com');
          const isImagePageReferer = /\/(Galleries|Other)\/.*\/i-[a-zA-Z0-9-]+\/?$/.test(refererPath);
          const normalizedRefererPath = (refererPath || '').replace(/\/+$/, '');
          const isSameImagePageReferer = normalizedRefererPath.endsWith('/' + route.canonicalImageId);

          if (isInternal && isImagePageReferer && isSameImagePageReferer && visitorId) {
            ctx.waitUntil(logArtView(env, 'chapter_exposure', route.canonicalImageId, request, sessionId, 'proxy', visitorId, 'l', 'internal', null, null, route.assetSource));
          } else if (!isInternal && referer) {
            ctx.waitUntil(logArtView(env, 'external_image', route.canonicalImageId, request, sessionId, 'proxy', visitorId, 'l', 'external', null, null, route.assetSource));
          } else if (!referer && !looksLikeSameSiteSubresource) {
            ctx.waitUntil(logArtView(env, 'direct_image', route.canonicalImageId, request, sessionId, 'proxy', visitorId, 'l', 'direct', null, null, route.assetSource));
          }

          // Only treat a request as a *verified* bot when Cloudflare says so.
          // UA matching is trivially spoofable and can poison bot intelligence.
          if (cfVerifiedBot && shouldPersistAnalyticsEvent(request, 'verified_bot')) {
            ctx.waitUntil(logVerifiedBot(env, route.canonicalImageId, request));
          }
        }
      }

      queueImageProxyFetchLog(ctx, env, request, {
        requesterInfo,
        imageId: route.canonicalImageId,
        imgSize: route.size,
        assetSource: route.assetSource,
        cacheStatus: 'hit',
        finalStatus: upgraded?.status || cached?.status || 200,
      });

      return withFrictionDebugHeaders(adaptImageResponseForRequestMethod(upgraded, request,r2Delivery?.browserProof,env?.IMAGE_BROWSER_CACHE_24H==='true'), frictionDebug);
    }
  } catch (e) {
    // Fail open on cache API issues.
    console.error('Cache lookup error:', e);
  }

  try {
    // Image bytes only need the origin manifest. imageIdMap is used by HTML
    // canonical/404 handling, not by binary image responses. Keeping it out of
    // this hot path avoids an unnecessary fetch + JSON parse on cold isolates.
    const smugMugUrls = r2Delivery?.sourceUrls?.length ? r2Delivery.sourceUrls : resolveImageUrls(await getManifest(ctx), route.canonicalImageId, route.size);

    if (smugMugUrls.length === 0) {
      queueImageProxyFetchLog(ctx, env, request, {
        requesterInfo,
        imageId: route.canonicalImageId,
        imgSize: route.size,
        assetSource: route.assetSource,
        cacheStatus: 'manifest-miss',
        finalStatus: 404,
      });
      return new Response("Image not found", {
        status: 404,
        headers: { "Cache-Control": "no-store" }
      });
    }

    // Log art views by size:
    // - L = can be a real chapter exposure OR an external embed
    // - S/M = ignored (thumbnails/prefetch/noise)
    // - XL = never logged from proxy (zoom intent is JS-only `xl_zoom` beacon)
    if (env?.DB) {
      const ua = request.headers.get("User-Agent") || '';
      const uaLower = ua.toLowerCase();

      // Internal synthetic agent (cache warmer) should NOT pollute analytics.
      // It intentionally fetches images "direct" (no referrer/cookies) to prime caches.
      const isCacheWarmer = uaLower.includes('k4-cache-warmer');

      // Read visitor_id from k4_vid cookie (Single Population Doctrine)
      const cookieHeader = request.headers.get('Cookie') || '';
      const vidCookieMatch = cookieHeader.match(/k4_vid=([^;]+)/);
      const visitorId = vidCookieMatch ? vidCookieMatch[1] : null;

      // Session bridge cookie (set by BaseLayout): enables session-scoped dedupe/recovery
      let sessionId = null;
      const sidCookieMatch = cookieHeader.match(/k4_sid=([^;]+)/);
      if (sidCookieMatch) {
        try {
          sessionId = decodeURIComponent(sidCookieMatch[1]);
        } catch {
          sessionId = sidCookieMatch[1];
        }
      }

      if (request.method === 'GET' && !isCacheWarmer && route.size === 'l' && shouldPersistAnalyticsEvent(request, 'image_view')) {
        const referer = request.headers.get('Referer') || '';
        const { secFetchSite } = getFetchHints(request);
        const looksLikeSameSiteSubresource = secFetchSite === 'same-origin' || secFetchSite === 'same-site';

        let refererUrl = null;
        try {
          refererUrl = referer ? new URL(referer) : null;
        } catch {
          refererUrl = null;
        }

        const refererHost = (refererUrl?.hostname || '').toLowerCase();
        const refererPath = refererUrl?.pathname || '';

        const isInternal =
          refererHost === 'localhost' ||
          refererHost === '127.0.0.1' ||
          refererHost.endsWith('k4studios.com');

        // Guardrail:
        // Only count *chapter exposure* when the L-size image was requested from an actual
        // image-detail page (…/i-XXXX) FOR THAT SAME IMAGE and the visitor has our k4_vid cookie.
        // This prevents hero/carousel/preload/OG-scraper traffic from inflating chapters.
        const isImagePageReferer = /\/(Galleries|Other)\/.*\/i-[a-zA-Z0-9-]+\/?$/.test(refererPath);
        const normalizedRefererPath = (refererPath || '').replace(/\/+$/, '');
        const canonicalId = route.canonicalImageId;
        const assetSource = route.assetSource;
        const isSameImagePageReferer = normalizedRefererPath.endsWith('/' + canonicalId);

        if (isInternal && isImagePageReferer && isSameImagePageReferer && visitorId) {
          ctx.waitUntil(logArtView(env, 'chapter_exposure', canonicalId, request, sessionId, 'proxy', visitorId, 'l', 'internal', null, null, assetSource));
        } else if (!isInternal && referer) {
          ctx.waitUntil(logArtView(env, 'external_image', canonicalId, request, sessionId, 'proxy', visitorId, 'l', 'external', null, null, assetSource));
        } else if (!referer && !looksLikeSameSiteSubresource) {
          ctx.waitUntil(logArtView(env, 'direct_image', canonicalId, request, sessionId, 'proxy', visitorId, 'l', 'direct', null, null, assetSource));
        }
      }
      
      // Only treat a request as a *verified* bot when Cloudflare says so.
      // UA matching is trivially spoofable and can poison bot intelligence.
      if (cfVerifiedBot && shouldPersistAnalyticsEvent(request, 'verified_bot')) {
        ctx.waitUntil(logVerifiedBot(env, route.canonicalImageId, request));
      }
    }

    const { response: upstreamResponse, meta: upstreamMeta } = await proxyImageWithFallback(smugMugUrls, canonicalRequest, route.size, { fresh: Boolean(r2Delivery?.revision) });
    let response = upstreamResponse;

    if (response?.status === 200 && r2Delivery?.revision) {
      const headers = new Headers(response.headers); headers.set('X-K4-Revision', r2Delivery.revision);
      response = new Response(response.body, { status: 200, headers });
    }

    if (response?.status === 200) {
      response = ensureNoAIHeaders(response, ['xl','src','x2'].includes(route.size));
    }

    // Cache successful responses under the canonical key.
    // Use waitUntil so we don't block serving.
    try {
      if (response?.status === 200) {
        ctx.waitUntil(caches.default.put(canonicalRequest, response.clone()));
      }
    } catch (e) {
      console.error('Cache put error:', e);
    }

    queueImageProxyFetchLog(ctx, env, request, {
      requesterInfo,
      imageId: route.canonicalImageId,
      imgSize: route.size,
      assetSource: route.assetSource,
      cacheStatus: 'miss',
      upstreamUrl: upstreamMeta?.upstreamUrl,
      upstreamFinalUrl: upstreamMeta?.upstreamFinalUrl,
      upstreamStatus: upstreamMeta?.upstreamStatus,
      finalStatus: response?.status || 500,
    });

    // If the request URL was prefixed, we still serve the canonical bytes.
    // The response headers are already long-lived, so clients + edge can cache as well.
    return withFrictionDebugHeaders(adaptImageResponseForRequestMethod(response, request,r2Delivery?.browserProof,env?.IMAGE_BROWSER_CACHE_24H==='true'), frictionDebug);
  } catch (err) {
    console.error("Image proxy error:", err);
    queueImageProxyFetchLog(ctx, env, request, {
      requesterInfo,
      imageId: route?.canonicalImageId,
      imgSize: route?.size,
      assetSource: route?.assetSource,
      cacheStatus: 'error',
      finalStatus: 500,
    });
    return new Response("Internal error", {
      status: 500,
      headers: { "Cache-Control": "no-store" }
    });
  }
}

// --------------------
// IMAGE PAGE POLICY
// --------------------
const PUBLIC_SITE_ORIGIN = 'https://www.k4studios.com';

function parseMerchantSketchRoute(pathname) {
  const match = String(pathname || '').match(/^(.*\/)(i-[a-zA-Z0-9]+)-sketch\/?$/i);
  if (!match) return null;

  return {
    basePath: `${match[1]}${match[2]}`,
    imageId: match[2],
  };
}

function getMarkedSchema(html, label) {
  const escapedLabel = String(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = String(html || '').match(
    new RegExp(`<script[^>]*data-k4-schema="${escapedLabel}"[^>]*>([\\s\\S]*?)<\\/script>`, 'i')
  );
  if (!match) return null;

  try {
    return JSON.parse(match[1]);
  } catch (_) {
    return null;
  }
}

function setMetaContent(value) {
  return {
    element(element) {
      element.setAttribute('content', String(value || ''));
    },
  };
}

function buildMerchantSketchSchemaHandler(variantUrl, productSchema) {
  return {
    element(element) {
      const schema = productSchema && typeof productSchema === 'object'
        ? JSON.parse(JSON.stringify(productSchema))
        : null;

      if (!schema) {
        element.remove();
        return;
      }

      const baseName = String(schema.name || 'Fine Art Photograph')
        .replace(/\s*-\s*(?:Sketch Series Print|Open Edition 5 x 7 Physical Photographic Print)\s*$/i, '')
        .trim();
      schema['@id'] = `${variantUrl}#product-sketch`;
      schema.name = `${baseName} - Open Edition 5 x 7 Physical Photographic Print`;
      schema.description = 'A finished, open-edition 5 x 7 physical photographic paper print. The buyer receives a tangible print shipped to the delivery address.';
      schema.mainEntityOfPage = { '@type': 'WebPage', '@id': variantUrl };
      delete schema.isRelatedTo;

      if (schema.offers && typeof schema.offers === 'object') {
        schema.offers['@id'] = `${variantUrl}#offer-sketch`;
        schema.offers.name = 'Open Edition 5 x 7 Physical Photographic Print';
        schema.offers.url = variantUrl;
      }

      const serialized = JSON.stringify(schema).replace(/</g, '\\u003c');
      element.setInnerContent(serialized, { html: true });
    },
  };
}

async function handleMerchantSketchPage(request, env, ctx, route) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
    });
  }

  const requestUrl = new URL(request.url);
  const baseUrl = new URL(route.basePath, PUBLIC_SITE_ORIGIN);
  baseUrl.pathname = route.basePath;
  baseUrl.search = '';

  const baseRequest = new Request(baseUrl.toString(), {
    method: 'GET',
    headers: request.headers,
    redirect: 'follow',
  });
  const baseResponse = await fetch(baseRequest);
  const contentType = baseResponse.headers.get('Content-Type') || '';

  if (!baseResponse.ok || !contentType.toLowerCase().includes('text/html')) {
    return await createBranded404Response(request);
  }

  // Preserve the base image route's canonical-gallery redirect while retaining
  // the Merchant suffix. Do not serve correct content at an incorrect gallery URL.
  const resolvedBaseUrl = new URL(baseResponse.url);
  const normalizedResolvedPath = resolvedBaseUrl.pathname.replace(/\/+$/g, '');
  const normalizedRequestedBasePath = route.basePath.replace(/\/+$/g, '');
  if (normalizedResolvedPath.toLowerCase() !== normalizedRequestedBasePath.toLowerCase()) {
    const canonicalSketchUrl = new URL(`${normalizedResolvedPath}-sketch`, requestUrl.origin);
    canonicalSketchUrl.search = requestUrl.search;
    return Response.redirect(canonicalSketchUrl.toString(), 301);
  }

  const sourceHtml = await baseResponse.text();
  const productSchema = getMarkedSchema(sourceHtml, 'sketch-product');

  // The K4 cart now performs native, server-verified checkout. The former
  // SmugMug URL marker was removed from image pages when that cutover went
  // live, so it must not be used as an eligibility gate for Merchant variants.
  // A purpose-built Sketch Product schema on a valid base image page is the
  // authoritative signal that the physical-print variant may be served.
  if (!productSchema) {
    return await createBranded404Response(request);
  }

  const variantUrl = `${PUBLIC_SITE_ORIGIN}${requestUrl.pathname}`;

  const headers = new Headers(baseResponse.headers);
  headers.delete('Content-Length');
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=300, s-maxage=3600');
  headers.set('X-K4-Merchant-Variant', 'sketch');

  const htmlResponse = new Response(sourceHtml, {
    status: 200,
    headers,
  });

  const transformed = new HTMLRewriter()
    .on('script[data-k4-schema="artwork-license"]', {
      element(element) { element.remove(); },
    })
    .on('script[data-k4-schema="sketch-product"]', buildMerchantSketchSchemaHandler(variantUrl, productSchema))
    .on('button[title="View Collector Notes"], button[title="Hide Collector Notes"]', {
      element(element) { element.remove(); },
    })
    .on('[data-k4-merchant-strip]', {
      element(element) { element.remove(); },
    })
    .on('meta[property="og:url"]', setMetaContent(variantUrl))
    .on('meta[name="twitter:url"]', setMetaContent(variantUrl))
    .on('link[rel="canonical"]', {
      element(element) { element.setAttribute('href', variantUrl); },
    })
    .transform(htmlResponse);

  if (request.method === 'HEAD') {
    return new Response(null, { status: 200, headers: transformed.headers });
  }

  return transformed;
}

function isImagePageRoute(pathname) {
  return /\/(Galleries|galleries|Other|other|Photography-Galleries)\/.*\/[iI]-[a-zA-Z0-9-]+\/?$/.test(pathname);
}

function extractImageId(pathname) {
  const match = pathname.match(/([iI]-[a-zA-Z0-9-]+)\/?$/);
  if (!match) return null;
  const raw = String(match[1]);
  if (raw.length < 2) return null;
  // Canonical prefix is lower-case i-; preserve the rest exactly for ID lookup.
  return `i-${raw.slice(2)}`;
}

function getParentGallery(pathname) {
  return pathname.replace(/\/[iI]-[a-zA-Z0-9-]+\/?$/, "");
}

let canonicalImageIdLookupCache = null;
let canonicalImageIdLookupManifestTime = 0;
let canonicalImageIdLookupMapTime = 0;

function getCanonicalImageIdLookup(manifest, imageIdMap) {
  if (
    canonicalImageIdLookupCache &&
    canonicalImageIdLookupManifestTime === manifestCacheTime &&
    canonicalImageIdLookupMapTime === imageIdMapCacheTime
  ) {
    return canonicalImageIdLookupCache;
  }

  const lookup = new Map();

  if (manifest && typeof manifest === 'object') {
    for (const key of Object.keys(manifest)) {
      if (!key) continue;
      const k = String(key);
      const lower = k.toLowerCase();
      if (!lookup.has(lower)) lookup.set(lower, k);
    }
  }

  if (imageIdMap && typeof imageIdMap === 'object') {
    for (const key of Object.keys(imageIdMap)) {
      if (!key) continue;
      const k = String(key);
      const lower = k.toLowerCase();
      if (!lookup.has(lower)) lookup.set(lower, k);
    }
  }

  canonicalImageIdLookupCache = lookup;
  canonicalImageIdLookupManifestTime = manifestCacheTime;
  canonicalImageIdLookupMapTime = imageIdMapCacheTime;
  return lookup;
}

function resolveCanonicalImageId(imageId, manifest, imageIdMap) {
  if (!imageId) return null;

  if (manifest && Object.prototype.hasOwnProperty.call(manifest, imageId)) {
    return imageId;
  }
  if (imageIdMap && Object.prototype.hasOwnProperty.call(imageIdMap, imageId)) {
    return imageId;
  }

  const lookup = getCanonicalImageIdLookup(manifest, imageIdMap);
  return lookup.get(String(imageId).toLowerCase()) || null;
}

async function createBranded404Response(request) {
  try {
    const reqUrl = new URL(request.url);
    const notFoundUrl = `${reqUrl.origin}/404.html`;
    const pageResp = await fetch(notFoundUrl, { method: 'GET' });

    if (pageResp && (pageResp.ok || pageResp.status === 404)) {
      const headers = new Headers(pageResp.headers);
      headers.set('Cache-Control', 'public, max-age=86400');
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      if (!headers.get('Content-Type')) {
        headers.set('Content-Type', 'text/html; charset=utf-8');
      }

      return new Response(pageResp.body, {
        status: 404,
        headers
      });
    }
  } catch (e) {
    console.error('Branded 404 fetch error:', e);
  }

  return new Response('Not Found', {
    status: 404,
    headers: {
      'Cache-Control': 'public, max-age=86400',
      'X-Robots-Tag': 'noindex, nofollow'
    }
  });
}

/**
 * Policy:
 * - If image exists:
 *   - If wrong gallery path -> 301 to canonical (from imageIdMap)
 *   - If case mismatch -> 301 to canonical casing
 *   - Else -> pass through (return null)
 * - If image missing:
 *   - 404 Not Found (never existed)
 *   (410 reserved for ghost sentinel i-k4studios and explicit _redirects only)
 */
async function handleImagePagePolicy(request, pathname, ctx, env) {
  const imageId = extractImageId(pathname);
  if (!imageId) return null;

  // Ghost image ID is a UI sentinel (state management) and should never be a real page.
  // If someone requests a URL ending in i-k4studios, it's always junk traffic.
  if (String(imageId).toLowerCase() === GHOST_IMAGE_ID.toLowerCase()) {
    const isSearch = isSearchBot(request);

    ctx.waitUntil(logEdgeEvent(env, '410', pathname, imageId, isSearch, request));
    return new Response("Gone", {
      status: 410,
      headers: {
        "Cache-Control": "public, max-age=86400",
        "X-Robots-Tag": "noindex, nofollow, noarchive, noimageindex"
      }
    });
  }

  // Preserve query string across canonical redirects (e.g., ?k4debug=1)
  let search = '';
  try {
    search = new URL(request.url).search || '';
  } catch (_) {
    search = '';
  }

  try {
    const [manifest, imageIdMap] = await Promise.all([
      getManifest(ctx),
      getImageIdMap(ctx)
    ]);

    const isSearch = isSearchBot(request);

    const canonicalImageId = resolveCanonicalImageId(imageId, manifest, imageIdMap);

    // Image exists (exact or case-insensitive canonical match)
    if (canonicalImageId) {
      const validPathsRaw = imageIdMap ? (imageIdMap[canonicalImageId] || imageIdMap[imageId]) : null;
      const requestedGalleryPath = getParentGallery(pathname);
      const requestedLower = String(requestedGalleryPath || '').toLowerCase();
      const requestedLookupLower = normalizeGalleryPathForSmart404(requestedGalleryPath);
      const knownGallerySet = getKnownGallerySetFromImageIdMap(imageIdMap);
      const isKnownGalleryExact = knownGallerySet.has(requestedLookupLower);
      const isKnownGalleryMissingLeaf = knownGallerySet.has(`${requestedLookupLower}/gallery`);

      if (!isKnownGalleryExact && !isKnownGalleryMissingLeaf) {
        ctx.waitUntil(logEdgeEvent(env, '404', pathname, imageId, isSearch, request));
        return await createBranded404Response(request);
      }

      if (validPathsRaw) {
        const validPaths = Array.isArray(validPathsRaw) ? validPathsRaw : [validPathsRaw];
        const matchedPath = validPaths.find(p => (p || "").toLowerCase() === requestedLookupLower);

        // Wrong path entirely:
        // - If the request is structurally shallower than a canonical path for this imageId
        //   (requested gallery path is a strict prefix of a canonical gallery path), treat it
        //   as mutation-probing and return a cheap cacheable 404.
        // - Otherwise, canonicalize to the first known valid path (preserve link equity).
        if (!matchedPath) {
          const galleryLeafPath = validPaths.find(p => {
            const pl = String(p || '').toLowerCase();
            return pl === `${requestedLookupLower}/gallery`;
          });

          if (galleryLeafPath) {
            const canonicalUrl = `https://www.k4studios.com${galleryLeafPath}/${canonicalImageId}${search}`;
            ctx.waitUntil(logEdgeEvent(env, '301', pathname, imageId, isSearch, request));
            return Response.redirect(canonicalUrl, 301);
          }

          const requestedPrefixLower = `${requestedLookupLower}/`;
          const isMissingLeafProbe = validPaths.some(p => {
            const pl = String(p || '').toLowerCase();
            return pl.length > requestedLookupLower.length && pl.startsWith(requestedPrefixLower);
          });

          if (isMissingLeafProbe) {
            // Image ID is valid and canonical path is known. For missing-leaf requests,
            // prefer canonical 301 recovery over 404 so search engines consolidate signals.
            const canonicalMissingLeafPath = validPaths.find(p => {
              const pl = String(p || '').toLowerCase();
              return pl.startsWith(requestedPrefixLower);
            }) || validPaths[0];
            if (canonicalMissingLeafPath) {
              const canonicalUrl = `https://www.k4studios.com${canonicalMissingLeafPath}/${canonicalImageId}${search}`;
              ctx.waitUntil(logEdgeEvent(env, '301', pathname, imageId, isSearch, request));
              return Response.redirect(canonicalUrl, 301);
            }
          }

          const canonicalUrl = `https://www.k4studios.com${validPaths[0]}/${canonicalImageId}${search}`;
          // Log edge event (fire and forget via waitUntil)
          ctx.waitUntil(logEdgeEvent(env, '301', pathname, imageId, isSearch, request));
          return Response.redirect(canonicalUrl, 301);
        }

        // Case/path mismatch or image-id case mismatch -> redirect to canonical casing.
        if (matchedPath !== requestedGalleryPath || canonicalImageId !== imageId) {
          const canonicalUrl = `https://www.k4studios.com${matchedPath}/${canonicalImageId}${search}`;
          // Log edge event (fire and forget via waitUntil)
          ctx.waitUntil(logEdgeEvent(env, '301', pathname, imageId, isSearch, request));
          return Response.redirect(canonicalUrl, 301);
        }
      } else if (canonicalImageId !== imageId) {
        const canonicalUrl = `https://www.k4studios.com${requestedGalleryPath}/${canonicalImageId}${search}`;
        ctx.waitUntil(logEdgeEvent(env, '301', pathname, imageId, isSearch, request));
        return Response.redirect(canonicalUrl, 301);
      }

      // Correct path -> pass through to origin static page
      return null;
    }

    // Image missing
    // Missing image:
    // - 404 for everyone (same behavior for crawlers and humans).
    // WHY 404 not 410: These IDs never existed — they're probe traffic or stale
    // references, not intentionally deleted content. 410 signals permanent removal
    // of something that *was* real, which poisons crawl trust at scale.
    // 410 is reserved for the ghost sentinel (i-k4studios) and explicit _redirects.
    ctx.waitUntil(logEdgeEvent(env, '404', pathname, imageId, isSearch, request));
    return await createBranded404Response(request);

  } catch (err) {
    console.error("Image page policy error:", err);
    // Fail open to origin to avoid accidental mass-410 on transient errors
    return null;
  }
}

// --------------------
// GATEWAY REQUEST HANDLER (FIREWALL)
// --------------------
const COORDINATED_CRAWL_PROOF_COOKIE = 'k4_activity_ok';
const COORDINATED_CRAWL_PENDING_COOKIE = 'k4_activity_pending';
const COORDINATED_CRAWL_VERIFY_PARAM = '__k4_verify';

function hasCookieValue(request, name, expectedValue = '1') {
  const cookieHeader = request.headers.get('Cookie') || '';
  return cookieHeader
    .split(';')
    .map((part) => part.trim())
    .some((part) => part === `${name}=${expectedValue}`);
}

function escapeHtmlAttribute(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function coordinatedCrawlChallengeResponse(url) {
  const continueUrl = new URL(url.toString());
  continueUrl.searchParams.set(COORDINATED_CRAWL_VERIFY_PARAM, '1');
  const continueHref = `${continueUrl.pathname}${continueUrl.search}`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Verify your visit | K4 Studios</title>
<style>body{margin:0;background:#151515;color:#eee;font:16px/1.5 system-ui,sans-serif;display:grid;min-height:100vh;place-items:center}.card{max-width:34rem;margin:2rem;padding:2rem;border:1px solid #444;background:#202020;text-align:center}.button{display:inline-block;margin-top:1rem;padding:.75rem 1.2rem;background:#d28a35;color:#111;text-decoration:none;font-weight:700;border-radius:.25rem}</style>
</head><body><main class="card"><h1>One quick check</h1><p>Please confirm you are a person before continuing to the gallery.</p><a class="button" rel="nofollow" href="${escapeHtmlAttribute(continueHref)}">Continue to K4 Studios</a></main></body></html>`;
  return new Response(html, {
    status: 403,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store, max-age=0',
      'Set-Cookie': `${COORDINATED_CRAWL_PENDING_COOKIE}=1; Max-Age=300; Path=/; Secure; HttpOnly; SameSite=Lax`,
      'X-K4-Friction': 'coordinated-proxy-crawl',
      'X-Robots-Tag': 'noindex, nofollow'
    }
  });
}

function coordinatedCrawlVerifiedResponse(url) {
  const destination = new URL(url.toString());
  destination.searchParams.delete(COORDINATED_CRAWL_VERIFY_PARAM);
  const location = `${destination.pathname}${destination.search}`;
  const headers = new Headers({
    'Location': location,
    'Cache-Control': 'private, no-store, max-age=0',
    'X-K4-Friction': 'coordinated-proxy-crawl-passed'
  });
  headers.append('Set-Cookie', `${COORDINATED_CRAWL_PROOF_COOKIE}=1; Max-Age=86400; Path=/; Secure; HttpOnly; SameSite=Lax`);
  headers.append('Set-Cookie', `${COORDINATED_CRAWL_PENDING_COOKIE}=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax`);
  return new Response(null, { status: 303, headers });
}

async function maybeHandleCoordinatedCrawlFriction(request, env) {
  if (request.method !== 'GET') return null;
  if (!(request.headers.get('Accept') || '').includes('text/html')) return null;
  if (request.cf?.botManagement?.verifiedBot) return null;

  const url = new URL(request.url);
  const completingCheck =
    url.searchParams.get(COORDINATED_CRAWL_VERIFY_PARAM) === '1'
    && hasCookieValue(request, COORDINATED_CRAWL_PENDING_COOKIE);
  const coordinatedCrawl = isCoordinatedProxyCrawlRequest(request, {
    pagePath: url.pathname,
    entryReferrer: completingCheck
      ? 'https://www.k4studios.com/'
      : (request.headers.get('Referer') || '')
  });
  if (!coordinatedCrawl || !(await getBotFrictionEnabled(env))) return null;
  if (completingCheck) return coordinatedCrawlVerifiedResponse(url);
  return coordinatedCrawlChallengeResponse(url);
}

async function handleGatewayRequest(request, env) {
  const url = new URL(request.url);
  const ua = request.headers.get("user-agent") || "";
  const accept = request.headers.get("accept") || "";
  const isVerifiedBot = Boolean(request.cf?.botManagement?.verifiedBot);
  const bypassHtmlSecurity = isVerifiedBot || isCleanHtmlCrawlerUA(ua);

  // Always allow these paths + HEAD/OPTIONS
  if (
    ALWAYS_ALLOWED.includes(url.pathname) ||
    request.method === "HEAD" ||
    request.method === "OPTIONS"
  ) {
    console.log("PROXY TARGET (always-allowed):", request.url);
    return fetch(request);
  }

  const isHTML = accept.includes("text/html");

  if (isHTML) {
    if (bypassHtmlSecurity) {
      console.log("PROXY TARGET (crawler-bypass):", request.url);
      return fetch(request);
    }

    // Country blocking (HTML only)
    const blockedCountries = (env.BLOCKED_COUNTRIES || "CN,RU,IR,KP")
      .split(",")
      .map(c => c.trim().toUpperCase());

    const country = request.cf?.country;
    if (country && blockedCountries.includes(country)) {
      return new Response("Access Denied", {
        status: 403,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Robots-Tag": "noindex, nofollow"
        }
      });
    }

    // Block obvious scraper UAs (HTML only)
    if (BLOCKED_BOTS.test(ua)) {
      console.log("Blocked UA:", ua);
      return new Response("Blocked", {
        status: 403,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Robots-Tag": "noindex, nofollow"
        }
      });
    }

  }

  console.log("PROXY TARGET (default):", request.url);
  return fetch(request);
}

// ====================
// SERP TRACKER SYSTEM
// ====================
// Track Google rankings via DataForSEO API
// Manual trigger only - bounded to 10 missing Google terms per request
// Cost: up to ~$0.08 per click (10 keywords x $0.008 each)

const OUR_DOMAINS = ['k4studios.com', 'www.k4studios.com'];
const MAX_RANK = 50; // Search depth for sparkline scaling
const DOORWAY_SERP_TITLE_TERMS = [
  "American Western Art",
  "Art of the West",
  "Black and White Cowboy Art",
  "Black and White Cowboy Photography",
  "Black and White Cowboy Photos",
  "Cinematic Western Art",
  "Cowboy Art Prints",
  "Cowboy Artwork Prints",
  "Cowboy Fine Art Photography",
  "Cowboy Fine Art Prints",
  "Cowboy Painterly Fine Art Photography",
  "Cowboy Pictures",
  "Cowboy Themed Artwork",
  "Cowboy Wall Art",
  "Fine Art Photography of the American West",
  "Historical Fine Art Photography Collection",
  "Modern Western Interior Design Art",
  "Old West Pictures",
  "Old Western Art",
  "Painterly Western Photography",
  "Rustic Western Interior Design Art",
  "Vintage Cowboy Art",
  "Vintage Western Art",
  "Western Art Photography",
  "Western Art Prints",
  "Western Artwork",
  "Western Black and White Photography",
  "Western Cowboy Art",
  "Western Cowboy Photography",
  "Western Cowboy Pictures",
  "Western Fine Art Photography",
  "Western Fine Art Photography Collection",
  "Western Frontier Art",
  "Western Interior Design Art",
  "Western Landscape Art",
  "Western Photography Art",
  "Western Photography Prints",
  "Western Photos",
  "Western Portrait Photography",
  "Western Storytelling Photography",
  "Western Wall Art",
  "Western Wall Art for Interior Designers",
  "Wild West Art",
  "Women of the Wild West",
  "WWII Themed Fine Art Prints"
];
const DOORWAY_SERP_TITLE_TERM_SET = new Set(
  DOORWAY_SERP_TITLE_TERMS.map((term) => term.toLowerCase())
);
const SERP_PRIORITY_ALTERNATIVE = 0;
const SERP_PRIORITY_DEFAULT = 5;

function groupSerpKeywords(keywords = []) {
  const ordered = [...keywords].sort((a, b) =>
    String(a.keyword || '').localeCompare(String(b.keyword || ''), undefined, { sensitivity: 'base' })
  );
  const regular = ordered.filter((kw) => Number(kw.priority) !== SERP_PRIORITY_ALTERNATIVE);
  return {
    primary: regular.filter((kw) =>
      !DOORWAY_SERP_TITLE_TERM_SET.has(String(kw.keyword || '').toLowerCase())
    ),
    doorway: regular.filter((kw) =>
      DOORWAY_SERP_TITLE_TERM_SET.has(String(kw.keyword || '').toLowerCase())
    ),
    alternative: ordered.filter((kw) => Number(kw.priority) === SERP_PRIORITY_ALTERNATIVE)
  };
}

async function loadSerpKeywordList(env) {
  const result = await env.DB.prepare(`
    SELECT keyword, priority
    FROM serp_keywords
    WHERE enabled = 1
    ORDER BY CASE WHEN priority = 0 THEN 1 ELSE 0 END, keyword COLLATE NOCASE ASC
  `).all();
  return result.results || [];
}

// Escape HTML to prevent XSS
function escapeHtml(s='') {
  return String(s)
    .replaceAll('&','&amp;')
    .replaceAll('<','&lt;')
    .replaceAll('>','&gt;')
    .replaceAll('"','&quot;')
    .replaceAll("'",'&#39;');
}

/**
 * Fetch SERP results from DataForSEO (Google only)
 */
async function fetchSerpFromDataForSEO(keyword, env) {
  const login = env.DATAFORSEO_LOGIN;
  const password = env.DATAFORSEO_PASSWORD;
  
  if (!login || !password) {
    throw new Error('DataForSEO credentials not configured');
  }
  
  const auth = btoa(`${login}:${password}`);
  
  const payload = [{
    keyword: keyword,
    location_name: "United States",
    language_name: "English",
    depth: 50
  }];
  
  const response = await fetch('https://api.dataforseo.com/v3/serp/google/organic/live/regular', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${auth}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  
  if (!response.ok) {
    throw new Error(`DataForSEO API error: ${response.status}`);
  }
  
  return response.json();
}

/**
 * Parse DataForSEO response and extract our rank
 */
function parseSerpResponse(data) {
  const result = {
    ourRank: null,
    ourUrl: null,
    allRankings: [],
    top3Urls: [],
    organicResults: []
  };
  
  try {
    const task = data?.tasks?.[0];
    if (!task || task.status_code !== 20000) {
      console.error('DataForSEO task failed:', task?.status_message);
      return result;
    }
    
    const items = task.result?.[0]?.items || [];
    
    let rank = 0;
    for (const item of items) {
      if (item.type === 'organic') {
        rank++;
        const url = item.url || '';
        const domain = item.domain || '';
        
        result.organicResults.push({ rank, url, domain, title: item.title || '' });
        
        if (rank <= 3) {
          result.top3Urls.push({ rank, url, domain });
        }
        
        if (OUR_DOMAINS.some(d => domain.includes(d))) {
          result.allRankings.push({ rank, url, title: item.title || '' });
          if (!result.ourRank) {
            result.ourRank = rank;
            result.ourUrl = url;
          }
        }
      }
    }
  } catch (err) {
    console.error('Error parsing SERP response:', err);
  }
  
  return result;
}

/**
 * Run a bounded SERP check batch for enabled keywords (Google only)
 */
async function runSerpCheck(env, requestedLimit = 10) {
  if (!env.DB) {
    throw new Error('Database not configured');
  }

  const limit = Math.max(1, Math.min(10, Number.parseInt(requestedLimit, 10) || 10));
  const checkedAt = new Date().toISOString().slice(0, 10);
  const pendingRow = await env.DB.prepare(`
    SELECT COUNT(*) AS count
    FROM serp_keywords k
    WHERE k.enabled = 1
      AND NOT EXISTS (
        SELECT 1 FROM serp_results r
        WHERE r.keyword = k.keyword
          AND r.engine = 'google'
          AND r.checked_at = ?
      )
  `).bind(checkedAt).first();
  const pendingBefore = Number(pendingRow?.count || 0);
  const keywords = await env.DB.prepare(`
    SELECT k.keyword
    FROM serp_keywords k
    WHERE k.enabled = 1
      AND NOT EXISTS (
        SELECT 1 FROM serp_results r
        WHERE r.keyword = k.keyword
          AND r.engine = 'google'
          AND r.checked_at = ?
      )
    ORDER BY CASE WHEN k.priority = 0 THEN 1 ELSE 0 END, k.keyword ASC
    LIMIT ?
  `).bind(checkedAt, limit).all();

  if (!keywords.results?.length) {
    return { checked: 0, errors: [], checkedAt, requested: limit, pendingBefore, remaining: 0, message: 'All enabled terms already have a Google result today' };
  }

  let checked = 0;
  const errors = [];

  for (const kw of keywords.results) {
    try {
      const response = await fetchSerpFromDataForSEO(kw.keyword, env);
      const parsed = parseSerpResponse(response);
      
      await env.DB.prepare(`
        INSERT OR REPLACE INTO serp_results 
        (keyword, engine, checked_at, our_rank, our_url, all_rankings, top_3_urls, full_serp_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        kw.keyword,
        'google',
        checkedAt,
        parsed.ourRank,
        parsed.ourUrl,
        JSON.stringify(parsed.allRankings),
        JSON.stringify(parsed.top3Urls),
        JSON.stringify(parsed.organicResults.slice(0, 10))
      ).run();
      
      checked++;
      await new Promise(r => setTimeout(r, 200));
      
    } catch (err) {
      errors.push(`${kw.keyword}: ${err.message}`);
      console.error(`SERP check failed for ${kw.keyword}:`, err);
    }
  }

  return {
    checked,
    errors,
    checkedAt,
    requested: limit,
    pendingBefore,
    remaining: Math.max(0, pendingBefore - checked)
  };
}

/**
 * Handle SERP dashboard request
 */
async function handleSerpDashboard(request, env) {
  const authResponse = checkSerpAuth(request, env);
  if (authResponse) return authResponse;
  
  if (!env.DB) {
    return new Response('Database not configured', { status: 500 });
  }
  
  const url = new URL(request.url);
  const requestedDays = url.searchParams.get('days') || 'all';
  const days = requestedDays === 'all'
    ? null
    : Math.max(1, Math.min(3650, parseInt(requestedDays, 10) || 30));
  
  try {
    const keywordList = await loadSerpKeywordList(env);
    
    const latestResults = await env.DB.prepare(`
      SELECT sr1.* FROM serp_results sr1
      INNER JOIN (
        SELECT keyword, engine, MAX(checked_at) as max_date
        FROM serp_results
        GROUP BY keyword, engine
      ) sr2 ON sr1.keyword = sr2.keyword AND sr1.engine = sr2.engine AND sr1.checked_at = sr2.max_date
      ORDER BY sr1.keyword
    `).all();
    
    const previousResults = await env.DB.prepare(`
      SELECT keyword, engine, our_rank
      FROM (
        SELECT
          keyword,
          engine,
          our_rank,
          ROW_NUMBER() OVER (PARTITION BY keyword, engine ORDER BY checked_at DESC) AS row_num
        FROM serp_results
        WHERE engine IN ('google', 'google_ai', 'bing')
      ) ranked
      WHERE row_num = 2
    `).all();
    
    const prevMap = new Map();
    for (const r of (previousResults.results || [])) {
      prevMap.set(`${r.keyword}\u0000${r.engine}`, r.our_rank);
    }
    
    let trendQuery = env.DB.prepare(`
      SELECT keyword, engine, checked_at, our_rank
      FROM serp_results
      WHERE engine IN ('google', 'google_ai', 'bing')
      ${days === null ? '' : 'AND checked_at >= ?'}
      ORDER BY keyword, checked_at
    `);
    if (days !== null) {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - days);
      trendQuery = trendQuery.bind(cutoff.toISOString().slice(0, 10));
    }
    const trendData = await trendQuery.all();
    
    const trendByKeyword = {};
    for (const r of (trendData.results || [])) {
      if (!trendByKeyword[r.keyword]) {
        trendByKeyword[r.keyword] = { google: [], google_ai: [], bing: [] };
      }
      if (trendByKeyword[r.keyword][r.engine]) {
        trendByKeyword[r.keyword][r.engine].push({ date: r.checked_at, rank: r.our_rank });
      }
    }
    
    const authHeader = request.headers.get('Authorization');
    const html = renderSerpDashboard({
      days,
      keywords: keywordList,
      latestResults: latestResults.results || [],
      previousMap: prevMap,
      trendByKeyword,
      authHeader
    });
    
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': 'private, no-store, max-age=0'
      }
    });
    
  } catch (err) {
    console.error('SERP dashboard error:', err);
    return new Response(`Error: ${err.message}`, { status: 500 });
  }
}

/**
 * Handle manual SERP fetch trigger
 */
async function handleSerpFetch(request, env) {
  const authResponse = checkSerpAuth(request, env);
  if (authResponse) return authResponse;
  
  try {
    const url = new URL(request.url);
    const result = await runSerpCheck(env, url.searchParams.get('limit') || '10');
    return new Response(JSON.stringify(result), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Handle keyword management
 */
async function handleSerpKeyword(request, env) {
  const authResponse = checkSerpAuth(request, env);
  if (authResponse) return authResponse;
  
  try {
    const body = await request.json();
    const { action, keyword, priority, group } = body;
    
    if (action === 'add' && keyword) {
      await env.DB.prepare(
        'INSERT OR REPLACE INTO serp_keywords (keyword, priority, enabled, track_google, track_bing) VALUES (?, ?, 1, 1, 0)'
      ).bind(keyword.toLowerCase().trim(), priority ?? SERP_PRIORITY_DEFAULT).run();
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (action === 'move' && keyword) {
      const targetPriority = group === 'alternative'
        ? SERP_PRIORITY_ALTERNATIVE
        : SERP_PRIORITY_DEFAULT;
      await env.DB.prepare(
        'UPDATE serp_keywords SET priority = ? WHERE keyword = ?'
      ).bind(targetPriority, keyword).run();
      return new Response(JSON.stringify({ success: true, group: targetPriority === SERP_PRIORITY_ALTERNATIVE ? 'alternative' : 'regular' }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }
    
    if (action === 'delete' && keyword) {
      await env.DB.prepare('DELETE FROM serp_keywords WHERE keyword = ?').bind(keyword).run();
      await env.DB.prepare('DELETE FROM serp_results WHERE keyword = ?').bind(keyword).run();
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }
    
    return new Response(JSON.stringify({ error: 'Invalid action' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
    
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Handle SERP launch page - quick links to search each keyword
 */
async function handleSerpLaunch(request, env) {
  const authResponse = checkSerpAuth(request, env);
  if (authResponse) return authResponse;
  
  if (!env.DB) {
    return new Response('Database not configured', { status: 500 });
  }
  
  try {
    const kwList = await loadSerpKeywordList(env);
    
    // Fetch today's logged ranks
    const today = new Date().toISOString().slice(0, 10);
    const todayRanks = await env.DB.prepare(`
      SELECT keyword, engine, our_rank FROM serp_results 
      WHERE checked_at = ?
    `).bind(today).all();
    
    // Build a map of today's ranks by keyword and engine
    const todayMap = {};
    for (const r of (todayRanks.results || [])) {
      if (!todayMap[r.keyword]) todayMap[r.keyword] = {};
      todayMap[r.keyword][r.engine] = r.our_rank;
    }
    
    const {
      primary: primaryKeywordList,
      doorway: doorwayTitleList,
      alternative: alternativeKeywordList
    } = groupSerpKeywords(kwList);

    const renderKeywordCard = (kw, idx, isAlternative = false) => {
      const safeKw = escapeHtml(kw.keyword);
      const todayData = todayMap[kw.keyword] || {};
      const hasRank = (engine) => Object.prototype.hasOwnProperty.call(todayData, engine) && todayData[engine] !== null;
      const displayRank = (engine) => hasRank(engine) ? todayData[engine] : '';
      const gVal = displayRank('google');
      const gaiVal = displayRank('google_ai');
      const bVal = displayRank('bing');
      const hasLogged = hasRank('google') || hasRank('google_ai') || hasRank('bing');
      const targetGroup = isAlternative ? 'regular' : 'alternative';
      const moveLabel = isAlternative ? 'Move Up' : 'Move Down';
      return `
        <div class="kw-card" data-keyword="${safeKw}">
          <div class="kw-header">
            <div class="kw-name">${safeKw}</div>
            <div class="kw-buttons">
              <button onclick="openGoogle(encodeURIComponent(this.closest('.kw-card').dataset.keyword))" class="btn google">Google</button>
              <button onclick="openBing(encodeURIComponent(this.closest('.kw-card').dataset.keyword))" class="btn bing">Bing</button>
              <button onclick="moveKeyword(this, this.closest('.kw-card').dataset.keyword, '${targetGroup}')" class="btn move">${moveLabel}</button>
            </div>
          </div>
          <div class="kw-inputs">
            <div class="input-group">
              <label>Google</label>
              <input type="number" id="g-${idx}" placeholder="#" min="0" max="100" value="${gVal}">
            </div>
            <div class="input-group">
              <label>G-AI</label>
              <input type="number" id="gai-${idx}" placeholder="#" min="0" max="100" value="${gaiVal}">
            </div>
            <div class="input-group">
              <label>Bing</label>
              <input type="number" id="b-${idx}" placeholder="#" min="0" max="100" value="${bVal}">
            </div>
            <div class="save-group">
              <button onclick="logRank(this, ${idx}, this.closest('.kw-card').dataset.keyword)" class="btn-log${hasLogged ? ' logged' : ''}">💾 Save</button>
              ${hasLogged ? '<span class="saved-date">Saved today</span>' : ''}
            </div>
          </div>
        </div>
      `;
    };

    const primaryKeywordCards = primaryKeywordList
      .map((kw, idx) => renderKeywordCard(kw, idx))
      .join('');
    const doorwayTitleCards = doorwayTitleList
      .map((kw, idx) => renderKeywordCard(kw, primaryKeywordList.length + idx))
      .join('');
    const alternativeStartIndex = primaryKeywordList.length + doorwayTitleList.length;
    const alternativeKeywordCards = alternativeKeywordList
      .map((kw, idx) => renderKeywordCard(kw, alternativeStartIndex + idx, true))
      .join('');
    const keywordCards = [
      primaryKeywordCards,
      doorwayTitleCards ? `
        <div class="section-divider">
          <div>
            <span class="section-kicker">Doorway Page Names</span>
            <strong>Search the doorway page name keyword phrases</strong>
          </div>
          <span>${doorwayTitleList.length} titles</span>
        </div>
        ${doorwayTitleCards}
      ` : '',
      `
        <div class="section-divider alternative-divider">
          <div>
            <span class="section-kicker">Organization</span>
            <strong>Alternative</strong>
          </div>
          <span>${alternativeKeywordList.length} terms</span>
        </div>
        ${alternativeKeywordCards || '<div class="empty alternative-empty">No alternative terms.</div>'}
      `
    ].filter(Boolean).join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>K4 SERP Launch Pad</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { 
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
      background: #1a1a1a; 
      color: #e0e0e0; 
      padding: 30px;
      max-width: 900px;
      margin: 0 auto;
    }
    h1 { color: #fff; margin-bottom: 10px; display: flex; align-items: center; gap: 15px; }
    h1 a { font-size: 14px; color: #4a9eff; text-decoration: none; }
    .subtitle { color: #888; margin-bottom: 30px; font-size: 14px; }
    .kw-card {
      background: #252525;
      border-radius: 10px;
      padding: 20px;
      margin-bottom: 15px;
    }
    .section-divider {
      margin: 34px 0 18px;
      padding: 14px 16px;
      border-top: 1px solid #444;
      border-bottom: 1px solid #333;
      background: #202020;
      color: #ddd;
      display: flex;
      justify-content: space-between;
      gap: 16px;
      align-items: center;
    }
    .section-divider strong {
      display: block;
      color: #fff;
      font-size: 15px;
      font-weight: 700;
    }
    .section-divider span {
      color: #888;
      font-size: 12px;
      white-space: nowrap;
    }
    .section-divider .section-kicker {
      display: block;
      color: #4a9eff;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      margin-bottom: 3px;
    }
    .kw-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 15px;
      margin-bottom: 15px;
    }
    .kw-name {
      font-size: 18px;
      font-weight: 500;
      color: #fff;
      text-transform: capitalize;
    }
    .kw-buttons {
      display: flex;
      gap: 10px;
    }
    .kw-inputs {
      display: flex;
      gap: 12px;
      align-items: center;
      flex-wrap: wrap;
      padding-top: 15px;
      border-top: 1px solid #333;
    }
    .input-group {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .input-group label {
      font-size: 11px;
      color: #888;
      text-transform: uppercase;
    }
    .input-group input {
      width: 60px;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid #444;
      background: #1a1a1a;
      color: #fff;
      font-size: 14px;
      text-align: center;
      -moz-appearance: textfield;
    }
    .input-group input::-webkit-outer-spin-button,
    .input-group input::-webkit-inner-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
    .input-group input:focus {
      outline: none;
      border-color: #4a9eff;
    }
    .btn {
      padding: 10px 24px;
      border-radius: 6px;
      text-decoration: none;
      font-weight: 500;
      font-size: 14px;
      border: none;
      cursor: pointer;
      transition: transform 0.1s, box-shadow 0.1s;
    }
    .btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
    }
    .btn.google {
      background: linear-gradient(135deg, #4285f4 0%, #34a853 50%, #fbbc05 75%, #ea4335 100%);
      background-size: 300% 300%;
      color: #fff;
    }
    .btn.bing {
      background: linear-gradient(135deg, #00809d 0%, #0078d4 100%);
      color: #fff;
    }
    .btn.move {
      background: #3f3f46;
      color: #e4e4e7;
      border: 1px solid #52525b;
    }
    .btn.move:hover { background: #52525b; }
    .alternative-divider {
      border-color: #7c3aed;
      background: #241a35;
    }
    .alternative-divider .section-kicker { color: #c4b5fd; }
    .alternative-empty {
      border: 1px dashed #4c3b63;
      border-radius: 8px;
      margin-bottom: 15px;
    }
    .btn-log {
      padding: 8px 16px;
      border-radius: 6px;
      border: none;
      background: #10b981;
      color: #fff;
      font-weight: 500;
      font-size: 14px;
      cursor: pointer;
      margin-left: auto;
    }
    .btn-log:hover { background: #059669; }
    .btn-log:disabled { background: #666; cursor: not-allowed; }
    .btn-log.saved { background: #fbbf24; color: #000; }
    .btn-log.logged { background: #6366f1; border: 1px solid #818cf8; }
    .btn-log.logged:hover { background: #4f46e5; }
    .save-group { display: flex; flex-direction: column; align-items: center; gap: 4px; margin-left: auto; }
    .saved-date { font-size: 10px; color: #10b981; }
    .tip {
      background: #252525;
      border-left: 4px solid #fbbf24;
      padding: 15px 20px;
      border-radius: 0 8px 8px 0;
      margin-top: 30px;
      font-size: 13px;
      color: #888;
    }
    .tip strong { color: #fbbf24; }
    .empty { text-align: center; color: #666; padding: 40px; }
  </style>
</head>
<body>
  <h1>
    🚀 SERP Launch Pad
    <a href="/__k4serp" target="_blank">📊 Dashboard</a>
  </h1>
  <p class="subtitle">Search each keyword, then log your rank (saves to dashboard)</p>
  
  ${keywordCards || '<div class="empty">No keywords configured. Add some in the dashboard.</div>'}
  
  <div class="tip">
    <strong>💡 Tip:</strong> Open this page in incognito first (Ctrl+Shift+N in Chrome, Ctrl+Shift+P in Edge/Firefox), 
    then click the search buttons - tabs will inherit incognito mode. Enter your rank (or leave blank if not found).
  </div>
  
  <script>
    function openGoogle(q) {
      window.open('https://www.google.com/search?q=' + q, '_blank');
    }
    
    function openBing(q) {
      window.open('https://www.bing.com/search?q=' + q, '_blank');
    }
    
    const authHeaderLp = ${JSON.stringify(request.headers.get('Authorization') || '')};

    function readRank(id, label) {
      const raw = document.getElementById(id).value.trim();
      if (raw === '') return null;
      const rank = Number(raw);
      if (!Number.isInteger(rank) || rank < 0 || rank > 100) {
        throw new Error(label + ' must be a whole number from 0 to 100');
      }
      return rank;
    }

    async function moveKeyword(btn, keyword, group) {
      const originalText = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Moving…';
      try {
        const res = await fetch('/__k4serp?op=keyword', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': authHeaderLp },
          body: JSON.stringify({ action: 'move', keyword, group })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.error) throw new Error(data?.error || 'Move failed');
        location.reload();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = originalText;
        alert(err?.message || 'Move failed');
      }
    }

    async function logRank(btn, idx, keyword) {
      let gRank;
      let gaiRank;
      let bRank;
      try {
        gRank = readRank('g-' + idx, 'Google rank');
        gaiRank = readRank('gai-' + idx, 'Google AI rank');
        bRank = readRank('b-' + idx, 'Bing rank');
      } catch (err) {
        alert(err.message);
        return;
      }

      if (gRank === null && gaiRank === null && bRank === null) {
        alert('Enter at least one rank');
        return;
      }
      
      btn.disabled = true;
      btn.textContent = 'Saving…';
      
      try {
        const res = await fetch('/__k4serp?op=log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': authHeaderLp },
          body: JSON.stringify({ 
            keyword, 
            google: gRank,
            google_ai: gaiRank,
            bing: bRank
          })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.error) throw new Error(data?.error || 'Failed to save');

        btn.textContent = 'Saved';
        btn.classList.add('saved');
        btn.classList.add('logged');
        // Update the saved date text
        const saveGroup = btn.parentElement;
        let dateSpan = saveGroup.querySelector('.saved-date');
        if (!dateSpan) {
          dateSpan = document.createElement('span');
          dateSpan.className = 'saved-date';
          saveGroup.appendChild(dateSpan);
        }
        dateSpan.textContent = 'Saved today';
        setTimeout(() => {
          btn.textContent = '💾 Save';
          btn.classList.remove('saved');
          btn.disabled = false;
        }, 1200);
      } catch (e) {
        btn.textContent = 'Retry';
        btn.title = e?.message || 'Save failed';
        alert(e?.message || 'Save failed');
        setTimeout(() => {
          btn.textContent = '💾 Save';
          btn.title = '';
          btn.disabled = false;
        }, 2000);
      }
    }
  </script>
</body>
</html>`;

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': 'private, no-store, max-age=0'
      }
    });
    
  } catch (err) {
    console.error('SERP launch error:', err);
    return new Response(`Error: ${err.message}`, { status: 500 });
  }
}

/**
 * Handle manual rank logging from launch pad
 */
async function handleSerpLog(request, env) {
  const authResponse = checkSerpAuth(request, env);
  if (authResponse) return authResponse;
  
  if (!env.DB) {
    return new Response(JSON.stringify({ error: 'Database not configured' }), { 
      status: 500, 
      headers: { 'Content-Type': 'application/json' } 
    });
  }
  
  try {
    const body = await request.json();
    const { keyword } = body;
    
    if (!keyword) {
      return new Response(JSON.stringify({ error: 'Keyword required' }), { 
        status: 400, 
        headers: { 'Content-Type': 'application/json' } 
      });
    }
    
    const normalizeRank = (value, label) => {
      if (value === null || value === undefined || value === '') return null;
      const rank = Number(value);
      if (!Number.isInteger(rank) || rank < 0 || rank > 100) {
        throw new Error(`${label} must be a whole number from 0 to 100`);
      }
      return rank;
    };
    const rankEntries = [
      ['google', normalizeRank(body.google, 'Google rank')],
      ['google_ai', normalizeRank(body.google_ai, 'Google AI rank')],
      ['bing', normalizeRank(body.bing, 'Bing rank')],
      ['bing_ai', normalizeRank(body.bing_ai, 'Bing AI rank')]
    ].filter(([, rank]) => rank !== null);

    if (!rankEntries.length) {
      return new Response(JSON.stringify({ error: 'Enter at least one rank' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const checkedAt = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const statements = rankEntries.map(([engine, rank]) => env.DB.prepare(`
      INSERT OR REPLACE INTO serp_results
      (keyword, engine, checked_at, our_rank, our_url, all_rankings, top_3_urls, full_serp_json)
      VALUES (?, ?, ?, ?, '', '[]', '[]', '{}')
    `).bind(keyword, engine, checkedAt, rank));
    await env.DB.batch(statements);
    
    return new Response(JSON.stringify({
      success: true,
      saved: rankEntries.map(([engine, rank]) => ({ engine, rank }))
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
    
  } catch (err) {
    console.error('SERP log error:', err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

function checkSerpAuth(request, env) {
  const auth = request.headers.get('Authorization');
  const expected = "Basic " + btoa("k4admin:" + (env.ANALYTICS_PASSWORD || "k4analytics2024"));
  
  if (auth !== expected) {
    return new Response('Unauthorized', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Basic realm="K4 SERP Tracker"' }
    });
  }
  return null;
}

function renderSerpDashboard({ days, keywords, latestResults, previousMap, trendByKeyword, authHeader }) {
  // Group results by keyword, then by engine
  const byKeywordEngine = {};
  for (const r of latestResults) {
    if (!byKeywordEngine[r.keyword]) byKeywordEngine[r.keyword] = {};
    byKeywordEngine[r.keyword][r.engine] = r;
  }
  
  const getValidRank = (rank) => {
    const n = Number(rank);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n;
  };

  const ranksByEngine = (engine) =>
    latestResults
      .filter(r => r.engine === engine)
      .map(r => getValidRank(r.our_rank))
      .filter(Boolean);

  const avg = (nums) => (nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length) : null);

  const googleRanks = ranksByEngine('google');
  const googleAiRanks = ranksByEngine('google_ai');
  const bingRanks = ranksByEngine('bing');

  const avgGoogle = avg(googleRanks);
  const avgGoogleAi = avg(googleAiRanks);
  const avgBing = avg(bingRanks);

  const lastCheck = latestResults.reduce((max, r) => !max || r.checked_at > max ? r.checked_at : max, null);
  const rankedGoogleCount = googleRanks.length;
  const rankedGoogleAiCount = googleAiRanks.length;
  const rankedBingCount = bingRanks.length;
  const rangeLabel = days === null ? 'Full history' : `${days} days`;

  const renderKeywordRow = (kw) => {
    const engines = byKeywordEngine[kw.keyword] || {};
    const googleResult = engines.google;
    const googleAiResult = engines.google_ai;
    const bingResult = engines.bing;
    
    const gRank = googleResult?.our_rank;
    const gaiRank = googleAiResult?.our_rank;
    const bRank = bingResult?.our_rank;
    
    const changeIcon = (engine, label, rank) => {
      const current = getValidRank(rank);
      const previous = getValidRank(previousMap.get(`${kw.keyword}\u0000${engine}`));
      const change = current !== null && previous !== null ? previous - current : null;
      if (change === null) return '';
      if (change > 0) return `<span class="delta up" title="${label} change vs previous check-in">▲${change}</span>`;
      if (change < 0) return `<span class="delta down" title="${label} change vs previous check-in">▼${Math.abs(change)}</span>`;
      return `<span class="delta flat" title="No ${label} change vs previous check-in">—</span>`;
    };
    
    const trendSet = trendByKeyword[kw.keyword] || { google: [], google_ai: [], bing: [] };
    const trend = trendSet.google || [];
    const recentTrend = trend;
    const sparkline = recentTrend.map(t => {
      const v = getValidRank(t.rank) ?? MAX_RANK;
      return Math.min(MAX_RANK, Math.max(1, v));
    });

    const validRecent = recentTrend.map(t => getValidRank(t.rank)).filter(Boolean);
    const trendPoints = recentTrend.length;
    const trendStart = validRecent.length ? validRecent[0] : null;
    const trendEnd = validRecent.length ? validRecent[validRecent.length - 1] : null;

    let trendPct = null;
    if (trendStart && trendEnd && trendStart > 0 && trendStart !== trendEnd) {
      // Lower rank is better => improvement = start - end
      trendPct = ((trendStart - trendEnd) / trendStart) * 100;
    }

    const trendBadge = (() => {
      if (!trendPoints) return '<span style="color:#666">n=0</span>';
      if (trendPct === null) return `<span style="color:#666">n=${trendPoints}</span>`;
      const isBetter = trendPct > 0;
      const color = isBetter ? '#10b981' : '#ef4444';
      const arrow = isBetter ? '▲' : '▼';
      return `<span style="color:${color}; font-weight:600">${arrow}${Math.abs(trendPct).toFixed(1)}% <span style="color:#666;font-weight:400">(n=${trendPoints})</span></span>`;
    })();
    
    const rankCell = (rank, engine, label) => {
      if (rank === null || rank === undefined) return '<td class="rank-cell">-</td>';
      const cls = rank > 0 && rank <= 3 ? 'rank-top3' : rank > 0 && rank <= 10 ? 'rank-top10' : '';
      return `<td class="rank-cell ${cls}">${rank} ${changeIcon(engine, label, rank)}</td>`;
    };

    const sparklinePoints = sparkline.map((v, i) => ({
      x: sparkline.length > 1 ? i * (70 / (sparkline.length - 1)) : 35,
      y: ((v - 1) / (MAX_RANK - 1)) * 20
    }));
    const sparklinePolyline = sparklinePoints.map((point) => `${point.x},${point.y}`).join(' ');
    const lastSparkPoint = sparklinePoints[sparklinePoints.length - 1];
    
    return `
      <tr>
        <td style="font-weight:500">${escapeHtml(kw.keyword)}</td>
        ${rankCell(gRank, 'google', 'Google')}
        ${rankCell(gaiRank, 'google_ai', 'Google AI')}
        ${rankCell(bRank, 'bing', 'Bing')}
        <td>
          <div class="trend-cell-row" data-keyword="${encodeURIComponent(kw.keyword)}" data-engine="google">
            <div class="trend-mini">
              ${sparkline.length ? `
                <svg class="sparkline" viewBox="0 0 70 20" preserveAspectRatio="none">
                  ${sparkline.length > 1 ? `<polyline fill="none" stroke="#4a9eff" stroke-width="1.5" points="${sparklinePolyline}"/>` : ''}
                  <circle cx="${lastSparkPoint.x}" cy="${lastSparkPoint.y}" r="2.5" fill="#4a9eff"/>
                </svg>
              ` : '<span>-</span>'}
            </div>
            <button class="trend-trigger" data-keyword="${encodeURIComponent(kw.keyword)}" title="Open Google, G-AI, and Bing trend charts">View</button>
            <span class="trend-summary">${trendBadge}</span>
          </div>
        </td>
        <td style="text-align:center">
          <button
            onclick="deleteKeyword(decodeURIComponent('${encodeURIComponent(kw.keyword)}'))"
            title="Remove keyword"
            style="background:none;border:1px solid #444;border-radius:6px;color:#ef4444;cursor:pointer;padding:2px 8px"
          >✕</button>
        </td>
      </tr>
    `;
  };

  const {
    primary: primaryKeywords,
    doorway: doorwayKeywords,
    alternative: alternativeKeywords
  } = groupSerpKeywords(keywords);
  const sectionRow = (kicker, label, count, extraClass = '') => `
    <tr class="keyword-section-row ${extraClass}">
      <td colspan="6">
        <span class="section-kicker">${kicker}</span>
        <strong>${label}</strong>
        <span class="section-count">${count} terms</span>
      </td>
    </tr>
  `;
  const keywordRows = [
    primaryKeywords.map(renderKeywordRow).join(''),
    doorwayKeywords.length ? sectionRow('Organization', 'Doorway Page Names', doorwayKeywords.length) : '',
    doorwayKeywords.map(renderKeywordRow).join(''),
    sectionRow('Organization', 'Alternative', alternativeKeywords.length, 'alternative-section-row'),
    alternativeKeywords.length
      ? alternativeKeywords.map(renderKeywordRow).join('')
      : '<tr><td colspan="6" class="empty-section">No alternative terms.</td></tr>'
  ].join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>K4 SERP Tracker</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #1a1a1a; color: #e0e0e0; padding: 20px; }
    h1 { color: #fff; margin-bottom: 20px; display: flex; align-items: center; gap: 15px; }
    h1 a { font-size: 14px; color: #4a9eff; text-decoration: none; }
    h2 { color: #888; font-size: 14px; text-transform: uppercase; margin: 30px 0 10px; }
    .stats { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 25px; }
    .stat { background: #252525; padding: 12px 20px; border-radius: 8px; }
    .stat .value { font-size: 24px; font-weight: bold; color: #4a9eff; }
    .stat .label { font-size: 11px; color: #888; margin-top: 2px; }
    .stat.good .value { color: #10b981; }
    table { width: 100%; border-collapse: collapse; background: #252525; border-radius: 8px; overflow: hidden; margin-bottom: 20px; }
    th, td { padding: 12px 15px; text-align: left; border-bottom: 1px solid #333; }
    th { background: #1a1a1a; color: #888; font-size: 12px; text-transform: uppercase; }
    tr:last-child td { border-bottom: none; }
    tr:hover { background: #2a2a2a; }
    .rank-cell { font-weight: bold; font-size: 16px; }
    .rank-top3 { color: #10b981; }
    .rank-top10 { color: #fbbf24; }
    .sparkline { width: 70px; height: 20px; }
    .trend-cell-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .trend-mini { width:70px; height:20px; display:flex; align-items:center; justify-content:center; color:#666; }
    .trend-engine-switch { display:inline-flex; border:1px solid #374151; border-radius:6px; overflow:hidden; }
    .trend-engine-btn {
      min-width:24px;
      padding:3px 6px;
      border:0;
      border-right:1px solid #374151;
      background:#171f2d;
      color:#94a3b8;
      font-size:10px;
      font-weight:700;
      cursor:pointer;
    }
    .trend-engine-btn:last-child { border-right:0; }
    .trend-engine-btn:hover { background:#273549; color:#e2e8f0; }
    .trend-engine-btn.active { background:#2563eb; color:#fff; }
    .trend-engine-btn[data-engine="google"] { color:#60a5fa; box-shadow:inset 0 -3px 0 #3b82f6; }
    .trend-engine-btn[data-engine="google_ai"] { color:#34d399; box-shadow:inset 0 -3px 0 #10b981; }
    .trend-engine-btn[data-engine="bing"] { color:#c084fc; box-shadow:inset 0 -3px 0 #a855f7; }
    .trend-engine-btn[data-engine="google"].active { color:#93c5fd; background:#172554; }
    .trend-engine-btn[data-engine="google_ai"].active { color:#6ee7b7; background:#052e2b; }
    .trend-engine-btn[data-engine="bing"].active { color:#e9d5ff; background:#3b0764; }
    .trend-heading { min-width:185px; }
    .trend-heading .trend-engine-switch { margin-bottom:7px; }
    .trend-heading-label { display:block; }
    .trend-trigger {
      background: #1f2937;
      color: #93c5fd;
      border: 1px solid #374151;
      border-radius: 6px;
      font-size: 11px;
      padding: 3px 8px;
      cursor: pointer;
    }
    .trend-trigger:hover { background: #273549; color: #bfdbfe; }
    .delta { margin-left: 6px; font-size: 12px; font-weight: 600; }
    .delta.up { color: #10b981; }
    .delta.down { color: #ef4444; }
    .delta.flat { color: #888; }
    .legend-card { background: #222; border: 1px solid #333; border-radius: 8px; padding: 14px 16px; margin-bottom: 16px; }
    .legend-title { color: #d1d5db; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; margin-bottom: 8px; }
    .legend-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px 14px; font-size: 13px; color: #b8b8b8; }
    .chip { display: inline-block; min-width: 56px; text-align: center; border-radius: 999px; border: 1px solid #3c3c3c; padding: 1px 8px; margin-right: 6px; font-size: 11px; font-weight: 700; letter-spacing: .02em; }
    .chip-green { color: #10b981; border-color: #215f4d; }
    .chip-yellow { color: #fbbf24; border-color: #6e5b1f; }
    .chip-white { color: #e5e7eb; border-color: #5f6368; }
    .chip-red { color: #ef4444; border-color: #6f2a2a; }
    .th-help { font-weight: 400; color: #666; text-transform: none; }
    .controls { display: flex; gap: 10px; margin-bottom: 20px; align-items: center; flex-wrap: wrap; }
    .controls a, .controls button { 
      color: #4a9eff; text-decoration: none; padding: 8px 16px; 
      border-radius: 6px; background: #333; border: none; cursor: pointer; font-size: 13px;
    }
    .controls a:hover, .controls button:hover { background: #444; }
    .controls a.active { background:#1d4ed8; color:#fff; }
    .controls button.primary { background: #2563eb; color: #fff; }
    .controls button.primary:hover { background: #1d4ed8; }
    .controls button:disabled { opacity:.65; cursor:wait; }
    .fetch-status { color:#94a3b8; font-size:12px; }
    .keyword-section-row td { background:#20242b; color:#d1d5db; padding:12px 15px; border-top:2px solid #3b4554; }
    .keyword-section-row:hover td { background:#20242b; }
    .keyword-section-row .section-kicker { display:block; color:#60a5fa; font-size:10px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; }
    .keyword-section-row strong { font-size:14px; }
    .keyword-section-row .section-count { float:right; color:#8b98aa; font-size:12px; }
    .alternative-section-row td { background:#241a35; border-top-color:#7c3aed; }
    .alternative-section-row:hover td { background:#241a35; }
    .alternative-section-row .section-kicker { color:#c4b5fd; }
    .empty-section { text-align:center; color:#777; background:#211c29; }
    .add-form { background: #252525; padding: 15px; border-radius: 8px; margin-bottom: 20px; display: flex; gap: 10px; align-items: center; }
    .add-form input { padding: 8px 12px; border-radius: 6px; border: 1px solid #444; background: #1a1a1a; color: #e0e0e0; }
    .add-form input[type="text"] { flex: 1; min-width: 200px; }
    .last-check { color: #666; font-size: 12px; margin-left: auto; }
    .trend-modal {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.65);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 20px;
      z-index: 9999;
    }
    .trend-modal.open { display: flex; }
    .trend-modal-card {
      width: min(980px, 96vw);
      background: #111827;
      border: 1px solid #374151;
      border-radius: 12px;
      padding: 16px;
      box-shadow: 0 25px 80px rgba(0, 0, 0, 0.55);
    }
    .trend-modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 12px;
    }
    .trend-modal-title { color: #e5e7eb; font-size: 16px; font-weight: 700; }
    .trend-modal-subtitle { color: #93a1b4; font-size: 12px; }
    .trend-modal-close {
      border: 1px solid #374151;
      background: #1f2937;
      color: #d1d5db;
      border-radius: 8px;
      font-size: 13px;
      padding: 6px 10px;
      cursor: pointer;
    }
    .trend-modal-close:hover { background: #273549; }
    .trend-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 10px;
    }
    .trend-panel {
      background: #0b1220;
      border: 1px solid #243247;
      border-radius: 10px;
      padding: 10px;
    }
    .trend-panel-title { font-size: 12px; color: #e5e7eb; margin-bottom: 6px; font-weight: 700; letter-spacing: .03em; text-transform: uppercase; }
    .trend-panel-meta { font-size: 11px; color: #93a1b4; margin-top: 6px; }
    .trend-large {
      width: 100%;
      height: 150px;
      display: block;
      border-radius: 8px;
      background: linear-gradient(180deg, rgba(37, 99, 235, 0.06), rgba(15, 23, 42, 0.02));
      border: 1px solid rgba(55, 65, 81, 0.45);
    }
  </style>
</head>
<body>
  <h1>
    🔍 K4 SERP Tracker 
    <a href="/__k4serp?op=launch">🚀 Launch Pad</a>
    <a href="/__k4stats">? Analytics</a>
  </h1>
  
  <div class="controls">
    <a href="?days=all" class="${days === null ? 'active' : ''}">Full History</a>
    <a href="?days=7" class="${days === 7 ? 'active' : ''}">7 Days</a>
    <a href="?days=30" class="${days === 30 ? 'active' : ''}">30 Days</a>
    <a href="?days=90" class="${days === 90 ? 'active' : ''}">90 Days</a>
    <span class="fetch-status" id="fetchStatus">Trends: ${rangeLabel}</span>
    <span class="last-check">Last: ${lastCheck || 'Never'}</span>
  </div>

  <div class="stats">
    <div class="stat">
      <div class="value">${keywords.length}</div>
      <div class="label">Keywords</div>
    </div>
    <div class="stat ${avgGoogle && avgGoogle <= 10 ? 'good' : ''}">
      <div class="value">${avgGoogle ? avgGoogle.toFixed(1) : '-'}</div>
      <div class="label">Avg Google (n=${rankedGoogleCount})</div>
    </div>
    <div class="stat ${avgGoogleAi && avgGoogleAi <= 10 ? 'good' : ''}">
      <div class="value">${avgGoogleAi ? avgGoogleAi.toFixed(1) : '-'}</div>
      <div class="label">Avg G-AI (n=${rankedGoogleAiCount})</div>
    </div>
    <div class="stat ${avgBing && avgBing <= 10 ? 'good' : ''}">
      <div class="value">${avgBing ? avgBing.toFixed(1) : '-'}</div>
      <div class="label">Avg Bing (n=${rankedBingCount})</div>
    </div>
    <div class="stat">
      <div class="value">${rankedGoogleCount}/${keywords.length}</div>
      <div class="label">Google Ranking</div>
    </div>
  </div>

  <div class="legend-card">
    <div class="legend-title">How To Read This</div>
    <div class="legend-grid">
      <div><span class="chip chip-green">Green</span>Rank is strong (Top 3) or trend is improving.</div>
      <div><span class="chip chip-yellow">Yellow</span>Rank is 4-10 (page one, not Top 3).</div>
      <div><span class="chip chip-white">White</span>Rank is 11+ (outside top 10).</div>
      <div><span class="chip chip-red">Red</span>Rank/trend is moving worse.</div>
      <div><strong>▲/▼</strong> beside any engine rank = positions improved or lost vs that engine's previous check-in.</div>
      <div><strong>Trend G/A/B</strong> switches the mini chart between Google, Google AI, and Bing for ${rangeLabel.toLowerCase()}.</div>
      <div><strong>View</strong> opens full-size charts for all 3 engines.</div>
    </div>
  </div>

  <h2>Keyword Rankings</h2>
  
  <table>
    <thead>
      <tr>
        <th>Keyword</th>
          <th>Google <span class="th-help">(vs prev)</span></th>
          <th>G-AI <span class="th-help">(vs prev)</span></th>
          <th>Bing <span class="th-help">(vs prev)</span></th>
        <th class="trend-heading">
          <span class="trend-engine-switch" id="trendEngineSwitch" title="Switch every trend graph">
            <button type="button" class="trend-engine-btn active" data-engine="google" title="Show Google trends">G</button>
            <button type="button" class="trend-engine-btn" data-engine="google_ai" title="Show Google AI trends">A</button>
            <button type="button" class="trend-engine-btn" data-engine="bing" title="Show Bing trends">B</button>
          </span>
          <span class="trend-heading-label">Trend <span class="th-help">(${rangeLabel}, lower is better)</span></span>
        </th>
        <th></th>
      </tr>
    </thead>
    <tbody>
      ${keywordRows || '<tr><td colspan="6" style="text-align:center;color:#888">No keywords. Add some below!</td></tr>'}
    </tbody>
  </table>

  <h2>Add Keyword</h2>
  <div class="add-form">
    <input type="text" id="newKeyword" placeholder="Enter keyword...">
    <button onclick="addKeyword()">+ Add</button>
  </div>

  <div id="trendModal" class="trend-modal" aria-hidden="true">
    <div class="trend-modal-card" role="dialog" aria-modal="true" aria-labelledby="trendModalTitle">
      <div class="trend-modal-header">
        <div>
          <div id="trendModalTitle" class="trend-modal-title">Trend Details</div>
          <div class="trend-modal-subtitle">Lower rank is better. Showing ${rangeLabel.toLowerCase()} per engine.</div>
        </div>
        <button type="button" class="trend-modal-close" id="trendModalClose">Close</button>
      </div>
      <div id="trendCharts" class="trend-grid"></div>
    </div>
  </div>

  <script>
    const _authHeader = ${JSON.stringify(authHeader || '')};
    const _trendByKeyword = ${JSON.stringify(trendByKeyword || {})};
    const _maxRank = ${JSON.stringify(MAX_RANK)};

    async function addKeyword() {
      const keyword = document.getElementById('newKeyword').value.trim();
      if (!keyword) return alert('Enter a keyword');
      
      const res = await fetch('/__k4serp?op=keyword', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': _authHeader },
        body: JSON.stringify({ action: 'add', keyword })
      });
      if (res.ok) location.reload();
      else { const d = await res.json().catch(() => null); alert(d?.error || 'Error adding keyword (' + res.status + ')'); }
    }
    
    async function deleteKeyword(keyword) {
      if (!confirm('Delete "' + keyword + '"?')) return;
      
      const res = await fetch('/__k4serp?op=keyword', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': _authHeader },
        body: JSON.stringify({ action: 'delete', keyword })
      });
      if (res.ok) location.reload();
      else { const d = await res.json().catch(() => null); alert(d?.error || 'Error deleting keyword (' + res.status + ')'); }
    }

    function normalizeSeries(rawSeries) {
      return (rawSeries || []).map((point) => {
        const num = Number(point.rank);
        const rank = Number.isFinite(num) && num > 0 ? num : _maxRank;
        return {
          date: point.date || '',
          rank: Math.min(_maxRank, Math.max(1, rank)),
          valid: Number.isFinite(num) && num > 0,
          rawRank: Number.isFinite(num) ? num : null
        };
      });
    }

    function buildMiniTrendSvg(series, stroke) {
      if (!series.length) return '<span>-</span>';
      const width = 70;
      const height = 20;
      const step = series.length > 1 ? width / (series.length - 1) : 0;
      const points = series.map((point, index) => ({
        x: series.length > 1 ? index * step : width / 2,
        y: ((point.rank - 1) / (_maxRank - 1)) * height
      }));
      const polyline = points.map((point) => point.x.toFixed(2) + ',' + point.y.toFixed(2)).join(' ');
      const last = points[points.length - 1];
      return '<svg class="sparkline" viewBox="0 0 70 20" preserveAspectRatio="none">'
        + (points.length > 1 ? '<polyline fill="none" stroke="' + stroke + '" stroke-width="1.5" points="' + polyline + '"/>' : '')
        + '<circle cx="' + last.x.toFixed(2) + '" cy="' + last.y.toFixed(2) + '" r="2.5" fill="' + stroke + '"/>'
        + '</svg>';
    }

    function updateMiniTrend(row, engine) {
      const keyword = decodeURIComponent(row.getAttribute('data-keyword') || '');
      const trendSet = _trendByKeyword[keyword] || { google: [], google_ai: [], bing: [] };
      const series = normalizeSeries(trendSet[engine] || []);
      const colors = { google: '#4a9eff', google_ai: '#34d399', bing: '#c084fc' };
      const mini = row.querySelector('.trend-mini');
      const summary = row.querySelector('.trend-summary');
      const latest = series.length ? series[series.length - 1] : null;
      if (mini) mini.innerHTML = buildMiniTrendSvg(series, colors[engine] || '#4a9eff');
      if (summary) {
        const latestText = !latest ? 'latest -' : latest.rawRank === 0 ? 'latest 0' : latest.rawRank !== null ? ('latest #' + latest.rawRank) : 'latest -';
        summary.textContent = latestText + ' (n=' + series.length + ')';
      }
      row.setAttribute('data-engine', engine);
    }

    function updateAllMiniTrends(engine) {
      document.querySelectorAll('.trend-cell-row').forEach((row) => updateMiniTrend(row, engine));
      document.querySelectorAll('#trendEngineSwitch .trend-engine-btn').forEach((button) => {
        button.classList.toggle('active', button.getAttribute('data-engine') === engine);
      });
    }

    function buildTrendSvg(series, stroke) {
      if (!series.length) {
        return '<div style="height:150px;display:flex;align-items:center;justify-content:center;color:#64748b;font-size:12px;">No data yet</div>';
      }
      const width = 320;
      const height = 150;
      const left = 26;
      const right = 12;
      const top = 10;
      const bottom = 22;
      const innerW = width - left - right;
      const innerH = height - top - bottom;
      const xStep = series.length > 1 ? innerW / (series.length - 1) : 0;

      const points = series.map((p, i) => {
        const x = left + (i * xStep);
        const y = top + ((p.rank - 1) / (_maxRank - 1)) * innerH;
        return x.toFixed(2) + ',' + y.toFixed(2);
      }).join(' ');

      const circles = series.map((p, i) => {
        const cx = left + (i * xStep);
        const cy = top + ((p.rank - 1) / (_maxRank - 1)) * innerH;
        const r = (i === series.length - 1) ? 3.2 : 2.2;
        const pointDate = p.date || 'unknown date';
        const pointLabel = p.valid ? ('Rank #' + p.rank) : ('No rank (plotted as #' + p.rank + ')');
        return '<circle cx="' + cx.toFixed(2) + '" cy="' + cy.toFixed(2) + '" r="' + r + '" fill="' + stroke + '" opacity="' + (p.valid ? 1 : 0.5) + '"><title>' + pointDate + ' - ' + pointLabel + '</title></circle>';
      }).join('');

      return ''
        + '<svg class="trend-large" viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none">'
        + '<line x1="' + left + '" y1="' + top + '" x2="' + left + '" y2="' + (height - bottom) + '" stroke="#334155" stroke-width="1" />'
        + '<line x1="' + left + '" y1="' + (height - bottom) + '" x2="' + (width - right) + '" y2="' + (height - bottom) + '" stroke="#334155" stroke-width="1" />'
        + '<line x1="' + left + '" y1="' + top + '" x2="' + (width - right) + '" y2="' + top + '" stroke="#1f2937" stroke-width="1" />'
        + '<polyline fill="none" stroke="' + stroke + '" stroke-width="2" points="' + points + '" />'
        + circles
        + '<text x="4" y="' + (top + 9) + '" fill="#64748b" font-size="10">#1</text>'
        + '<text x="2" y="' + (height - bottom) + '" fill="#64748b" font-size="10">#' + _maxRank + '</text>'
        + '</svg>';
    }

    function buildPanelHtml(label, series, stroke) {
      const valid = series.filter((p) => p.valid).map((p) => p.rank);
      const latestPoint = series.length ? series[series.length - 1] : null;
      const latest = latestPoint?.rawRank ?? null;
      const earliest = valid.length ? valid[0] : null;
      const latestValid = latestPoint?.valid ? latestPoint.rank : null;
      const delta = latestValid !== null && earliest !== null ? (earliest - latestValid) : null;
      const deltaText = delta === null
        ? 'change: n/a'
        : (delta > 0 ? ('change: +' + delta + ' (better)') : delta < 0 ? ('change: -' + Math.abs(delta) + ' (worse)') : 'change: 0');
      const rangeText = series.length && series[0].date && series[series.length - 1].date
        ? (series[0].date + ' to ' + series[series.length - 1].date)
        : 'date range unavailable';

      return ''
        + '<div class="trend-panel">'
        + '<div class="trend-panel-title">' + label + (latest !== null ? (' <span style="color:#93c5fd;font-weight:600">Latest: ' + (latest === 0 ? '0' : '#' + latest) + '</span>') : ' <span style="color:#64748b;font-weight:500">Latest: n/a</span>') + '</div>'
        + buildTrendSvg(series, stroke)
        + '<div class="trend-panel-meta">' + deltaText + ' | points: ' + series.length + ' | ' + rangeText + ' | hover points for exact values</div>'
        + '</div>';
    }

    function openTrendModal(keywordEncoded) {
      const keyword = decodeURIComponent(keywordEncoded || '');
      const trendSet = _trendByKeyword[keyword] || { google: [], google_ai: [], bing: [] };
      const googleSeries = normalizeSeries(trendSet.google);
      const googleAiSeries = normalizeSeries(trendSet.google_ai);
      const bingSeries = normalizeSeries(trendSet.bing);

      const charts = document.getElementById('trendCharts');
      const title = document.getElementById('trendModalTitle');
      const modal = document.getElementById('trendModal');
      if (!charts || !title || !modal) return;

      title.textContent = 'Trend Details: ' + keyword;
      charts.innerHTML = [
        buildPanelHtml('Google', googleSeries, '#60a5fa'),
        buildPanelHtml('G-AI', googleAiSeries, '#34d399'),
        buildPanelHtml('Bing', bingSeries, '#c084fc')
      ].join('');

      modal.classList.add('open');
      modal.setAttribute('aria-hidden', 'false');
    }

    function closeTrendModal() {
      const modal = document.getElementById('trendModal');
      if (!modal) return;
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
    }

    document.querySelectorAll('.trend-trigger').forEach((btn) => {
      btn.addEventListener('click', () => openTrendModal(btn.getAttribute('data-keyword')));
    });

    document.querySelectorAll('#trendEngineSwitch .trend-engine-btn').forEach((button) => {
      button.addEventListener('click', () => updateAllMiniTrends(button.getAttribute('data-engine') || 'google'));
    });
    updateAllMiniTrends('google');

    const trendModal = document.getElementById('trendModal');
    const trendModalClose = document.getElementById('trendModalClose');
    if (trendModal) {
      trendModal.addEventListener('click', (event) => {
        if (event.target === trendModal) closeTrendModal();
      });
    }
    if (trendModalClose) {
      trendModalClose.addEventListener('click', closeTrendModal);
    }
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeTrendModal();
    });
  </script>
</body>
</html>`;
}

// --------------------
// WORKER ENTRY POINT
// --------------------
export default {
  async fetch(request, env, ctx) {
    const retained=retainedImageRequest(request,env);
    if(retained instanceof Response)return retained;
    request=retained;
    // Reject the confirmed rotating crawl before origin fetches, image work,
    // analytics delegation, or database access. Never cache this response.
    if (isRotatingProxyCrawlRequest(request)) {
      return new Response('Blocked', {
        status: 403,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'private, no-store',
          'X-K4-Block': 'rotating-proxy-crawl',
        },
      });
    }
    const url = new URL(request.url);

    if (url.pathname === '/__k4img/view') return handleImageView(request, env || {});

    // -----------------------------------------------------
    // Legacy namespace trust + probe rejection (ingress)
    // -----------------------------------------------------
    // Policy:
    // - Trust known legacy namespaces (e.g., /Photography-Galleries/) and let image-page policy handle canonicalization.
    // - Reject unknown /i-xxxxx URLs outside known namespaces as crawler probes (cheap 404, no slash-normalization).
    const path = url.pathname;
    const lowerPath = path.toLowerCase();

    // Merchant Center gets a purpose-built physical Sketch product page without
    // duplicating the static Astro build. This is URL-based, not bot-based: every
    // visitor receives the same transformed response for an allowlisted -sketch URL.
    // It must run before generic image-id validation because the origin only has
    // the base /i-xxxxx page.
    const merchantSketchRoute = parseMerchantSketchRoute(path);
    if (merchantSketchRoute) {
      return handleMerchantSketchPage(request, env, ctx, merchantSketchRoute);
    }

    // Zone firewall parity: reject PHP probes before any origin, proxy, or
    // analytics work. K4 has no PHP routes, so these are always hostile/noise.
    if (lowerPath.includes('.php')) {
      return new Response('Blocked', {
        status: 403,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Robots-Tag': 'noindex, nofollow',
          'Cache-Control': 'no-store'
        }
      });
    }

    // Legacy SmugMug keyword URL junk should always be hard-404.
    // Prevents homepage fallback with junk path preserved in the address bar.
    if (/(^|\/)keyword(?:\/|$)/i.test(path)) {
      return await createBranded404Response(request);
    }

    // Legacy Photoshootsandevents is an old scraped-url archive, not a public surface.
    // Must run BEFORE the imageIdAtEnd namespace guard, which would 404
    // /Photoshootsandevents/.../i-xxx as an unknown namespace.
    if (/^\/Photoshootsandevents(\/|$)/i.test(path)) {
      return new Response('Gone', {
        status: 410,
        headers: { 'X-Robots-Tag': 'noindex', 'Cache-Control': 'public, max-age=86400' }
      });
    }

    // Legacy /Other/Photo-Shoots* are old scraped archive URLs, not a public surface.
    // Must run before the image-page pipeline which would 404 on unknown image IDs.
    if (/^\/Other\/Photo-Shoots/i.test(path)) {
      return new Response('Gone', {
        status: 410,
        headers: { 'X-Robots-Tag': 'noindex', 'Cache-Control': 'public, max-age=86400' }
      });
    }

    // Legacy SmugMug/K4 lightbox endpoint. K4 now uses real /all gallery pages.
    if (lowerPath === '/galleries/lightbox') {
      return new Response('Not Found', {
        status: 404,
        headers: { 'X-Robots-Tag': 'noindex', 'Cache-Control': 'public, max-age=86400' }
      });
    }

    const imageIdAtEnd = /\/(i-[a-zA-Z0-9-]+)(?:\/[A-Z])?\/?$/.test(path);
    const isLegacyNamespace = path === '/Photography-Galleries' || path.startsWith('/Photography-Galleries/');
    const isKnownNamespace =
      isLegacyNamespace ||
      path.startsWith('/Galleries/') ||
      path.startsWith('/Other/') ||
      path.startsWith('/galleries/') ||
      path.startsWith('/other/');

    if (imageIdAtEnd && !isKnownNamespace) {
      return await createBranded404Response(request);
    }

    // Legacy SmugMug image detail variants sometimes append a single-letter
    // segment (most commonly "/A") after the image id. These now 404 on origin,
    // but we can recover them cheaply by canonicalizing to "/.../i-xxxxx".
    // Scope this to known namespaces only so random probe paths are still rejected.
    if (isKnownNamespace && /\/[iI]-[a-zA-Z0-9-]+\/[A-Z]\/?$/.test(path)) {
      url.pathname = path.replace(/\/([A-Z])\/?$/, '');
      return Response.redirect(url.toString(), 301);
    }

    // =====================================================
    // LEGACY Traditional-Photos → Fine-Art-Photography REDIRECTS
    // "Traditional-Photos" was the old SmugMug name for what is now
    // "Fine-Art-Photography" on the new site. Simple segment swap covers
    // every sub-path and image-level URL universally.
    //
    // Why at the worker: Netlify _redirects had a catch-all that served the
    // homepage body with 410 status — users saw the homepage on a dead URL.
    // Handling here gives instant effect without a site rebuild.
    // =====================================================
    if (/\/traditional-photos(?:\/|$)/i.test(path)) {
      const rewritten = path.replace(/\/Traditional-Photos/i, '/Fine-Art-Photography');
      return Response.redirect(`https://www.k4studios.com${rewritten}`, 301);
    }

    // =====================================================
    // INVALID GALLERY IMAGE PATH GUARD (EARLY)
    // Prevent crawler structure guessing from burning worker.
    //
    // NOTE: K4 has legitimate image pages like /Galleries/.../Color/i-xxxxx.
    // This guard intentionally targets only the shallow guessed shape seen in crawls:
    //   /Galleries/<slug>/i-xxxxx
    //
    // Ordering note:
    // - This runs BEFORE trailing-slash canonicalization so we don't spend a 301 on junk.
    // =====================================================
    if (/^\/(?:Galleries|galleries)\/[^/]+\/i-[a-zA-Z0-9-]+\/?$/.test(path)) {
      return await createBranded404Response(request);
    }

    // Missing-leaf probe detection is handled universally in image-page policy
    // via imageIdMap comparison (no gallery-specific hardcoding here).

    // 0) Canonicalize trailing slashes (except root) at ingress.
    // This should run before any routing/DB/image-policy logic executes.
    if (path.length > 1 && path.endsWith('/')) {
      url.pathname = path.replace(/\/+$/g, '');
      return Response.redirect(url.toString(), 301);
    }
    
    // === VISITOR ID (Single Population Doctrine) ===
    // Crawlable documents never persist identity server-side.
    // If the browser has not set k4_vid yet, treat this request as anonymous
    // rather than inventing a canonical identity in the worker.
    const visitorId = getVisitorIdFromRequest(request);
    const hasVisitorIdCookie = Boolean(visitorId);

    // 0) Bot short-circuit for /track — prevent Netlify function burn
    // Verified bots (Googlebot, Applebot, Bingbot, etc.) get 204 No Content
    // Humans still hit the function. Bots never do.
    if (
      url.pathname.startsWith('/track') &&
      request.cf?.botManagement?.verifiedBot
    ) {
      return new Response(null, { status: 204 });
    }

    // 0a) Analytics tracking endpoints — delegated to analytics worker
    // NOTE: Client uses /__k4e as a less-adblock-prone alias.
    if (url.pathname === "/track" || url.pathname === "/__k4e") {
      if (env.ANALYTICS_ENABLED === "true" && env.ANALYTICS) {
        return env.ANALYTICS.fetch(request);
      }
      if (request.method === "OPTIONS") return handleTrackOptions(request);
      return handleTrackRequest(request, env, ctx);
    }

    if (url.pathname === "/edge-event") {
      if (env.ANALYTICS_ENABLED === "true" && env.ANALYTICS) {
        return env.ANALYTICS.fetch(request);
      }
      return handleEdgeEvent(request, env);
    }

    // 0a2) State pixels — delegated to analytics worker
    if (url.pathname === "/_state") {
      if (env.ANALYTICS_ENABLED === "true" && env.ANALYTICS) {
        return env.ANALYTICS.fetch(request);
      }
      return new Response("Analytics delegation required", { status: 503 });
    }

    // 0b) Analytics — all /__k4stats paths delegated to analytics worker
    if (url.pathname.startsWith("/__k4stats")) {
      if (env.ANALYTICS_ENABLED === "true" && env.ANALYTICS) {
        return env.ANALYTICS.fetch(request);
      }
      // Fallback: run dashboard locally if delegation disabled
      if (url.pathname === "/__k4stats") {
        return handleDashboardRequest(request, env, ctx);
      }
      return new Response("Analytics delegation required", { status: 503 });
    }

    // 0g) SERP Tracker — route all SERP sub-paths here so they work
    //     even when only /__k4serp is in the Cloudflare route table.
    if (url.pathname === "/__k4serp" || url.pathname.startsWith("/__k4serp/")) {
      const subPath = url.pathname.replace("/__k4serp", "") || "/";
      // Also support ?op= query param for when sub-paths don't reach the worker
      const op = url.searchParams.get("op") || subPath;

      // POST sub-routes
      if (request.method === "POST") {
        if (op === "/keyword" || op === "keyword") return handleSerpKeyword(request, env);
        if (op === "/fetch"   || op === "fetch")   return handleSerpFetch(request, env);
        if (op === "/log"     || op === "log")     return handleSerpLog(request, env);
      }

      // GET sub-routes
      if (op === "/launch" || op === "launch") return handleSerpLaunch(request, env);

      // Default: dashboard
      return handleSerpDashboard(request, env);
    }

    // Apply selective activity-level friction before gallery and image-detail
    // routing, since those routes intentionally bypass the general gateway.
    // This never applies to analytics/admin/SERP/image-binary endpoints above.
    const coordinatedCrawlFriction = await maybeHandleCoordinatedCrawlFriction(request, env);
    if (coordinatedCrawlFriction) return coordinatedCrawlFriction;

    // 1) Image detail pages: apply policy first, then log art view
    if (isImagePageRoute(url.pathname)) {
      const policyResponse = await handleImagePagePolicy(request, url.pathname, ctx, env);
      if (policyResponse) return policyResponse;
      
      // Log image page view (someone viewing an image detail page)
      const imageId = extractImageId(url.pathname);
      if (imageId && env?.DB) {
        ctx.waitUntil(logArtView(env, 'image_page', imageId, request, null, 'proxy', visitorId));
        
        // No k4_vid cookie = external/bot/no-JS access (not a returning human)
        // These get their own classification separate from chapter_view
        if (!hasVisitorIdCookie) {
          ctx.waitUntil(logArtView(env, 'external_image_page', imageId, request, null, 'proxy', visitorId));
        }
      }
      
      const response = await fetch(request);
      if (response.status === 404) {
        const branded404 = await createBranded404Response(request);
        return branded404;
      }
      return response;
    }

    // 2) Gallery pages: pass through.
    // Gallery views are tracked via JS (/track → gallery_view). Do not double-log here.
    if ((url.pathname.startsWith("/Galleries/") || url.pathname.startsWith("/Other/") || url.pathname.startsWith("/galleries/") || url.pathname.startsWith("/other/")) && 
        !url.pathname.includes("/i-")) {
      const response = await fetch(request);
      return response;
    }

    // 3) /img proxy routes — no cookie for binary image responses
    if (url.pathname.startsWith("/proxy/")) {
      const rewritten = rewriteLegacyProxyToImgRequest(request);
      if (!rewritten) {
        return new Response("Invalid proxy route", {
          status: 400,
          headers: { "Cache-Control": "no-store" }
        });
      }
      return handleImageRequest(rewritten, ctx, env);
    }

    if (url.pathname.startsWith("/img/")) {
      return handleImageRequest(request, ctx, env);
    }

    // 4) Everything else: gateway firewall
    try {
      console.log("PROXY TARGET (gateway):", request.url);
      return await handleGatewayRequest(request, env);
    } catch (err) {
      console.error("Gateway error (failing open):", err);
      console.log("PROXY TARGET (fallback):", request.url);
      return fetch(request);
    }
  }
};
