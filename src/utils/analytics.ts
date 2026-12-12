import { normalizeCollectionControl } from './collectionControlEvent.mjs';
import { ARMATURE_EVENT_TYPES } from './armatureEvents.mjs';

/**
 * K4 Analytics - Client-side tracking helper
 * 
 * Sends events to tracking endpoint on Cloudflare Worker
 * Uses sendBeacon for reliable delivery even on page unload
 */

const EDGE_ANALYTICS_ORIGIN = 'https://edge.k4studios.com';
const TRACK_ENDPOINT = `${EDGE_ANALYTICS_ORIGIN}/__k4e`;
const VISITOR_STORAGE_KEY = 'k4_vid';
const VISITOR_WINDOW_KEY = '__K4_VISITOR_ID';
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
const SESSION_TIMEOUT_SECONDS = Math.floor(SESSION_TIMEOUT_MS / 1000);
const SESSION_ID_KEY = 'k4_session_id';
const SESSION_LAST_ACTIVITY_KEY = 'k4_session_last_activity';
const ENTRY_REFERRER_KEY = 'k4_entry_referrer';
const CAMPAIGN_ATTRIBUTION_KEY = 'k4_campaign_attribution';
const PREVIOUS_PAGE_KEY = 'k4_previous_page';
const VISITOR_STATUS_KEY = 'k4_visitor_status';
let PAGE_INSTANCE_ID = safeRandomId();

let inMemorySessionId: string | null = null;
let inMemorySessionLastActivity: number | null = null;
let inMemoryVisitorId: string | null = null;
let inMemoryVisitorStatus: 'new' | 'returning' | null = null;
let visitorCreatedBeforeSession = false;

function getCurrentHostname(): string {
  if (typeof window === 'undefined') return '';
  return String(window.location.hostname || '').toLowerCase();
}

function isProductionK4Host(hostname: string): boolean {
  return hostname.endsWith('k4studios.com') && hostname !== 'edge.k4studios.com';
}

function getReferrerHostname(): string {
  if (typeof document === 'undefined') return '';
  try {
    return new URL(document.referrer).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function shouldRotateSessionForProdEntry(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const currentHostname = getCurrentHostname();
  if (!isProductionK4Host(currentHostname)) return false;

  const referrerHostname = getReferrerHostname();
  if (!referrerHostname) return false;

  return referrerHostname === 'edge.k4studios.com'
    || referrerHostname === 'localhost'
    || referrerHostname.startsWith('localhost:');
}

function clearSessionAttribution(): void {
  try {
    sessionStorage.removeItem('k4_event_order');
    sessionStorage.removeItem(ENTRY_REFERRER_KEY);
    sessionStorage.removeItem(CAMPAIGN_ATTRIBUTION_KEY);
    sessionStorage.removeItem(PREVIOUS_PAGE_KEY);
  } catch {
    // ignore
  }
}

function persistSessionId(sessionId: string, now: number, rotated = false): string {
  let visitorStatus = getVisitorStatus();
  if (rotated || !visitorStatus) {
    // A missing/rotated session alone does not prove a previous visit. Resolve
    // identity before deciding, including when bootstrap already minted the ID.
    getVisitorId();
    visitorStatus = visitorCreatedBeforeSession ? 'new' : 'returning';
  }
  visitorCreatedBeforeSession = false;
  inMemoryVisitorStatus = visitorStatus;
  inMemorySessionId = sessionId;
  inMemorySessionLastActivity = now;
  try {
    sessionStorage.setItem(SESSION_ID_KEY, sessionId);
    sessionStorage.setItem(SESSION_LAST_ACTIVITY_KEY, String(now));
    if (visitorStatus === 'new' || visitorStatus === 'returning') {
      sessionStorage.setItem(VISITOR_STATUS_KEY, visitorStatus);
    }
  } catch {
    // ignore
  }
  if (rotated) clearSessionAttribution();
  setK4Cookie('k4_sid', sessionId, SESSION_TIMEOUT_SECONDS);
  setK4Cookie('k4_session_last_activity', String(now), SESSION_TIMEOUT_SECONDS);
  if (visitorStatus === 'new' || visitorStatus === 'returning') {
    setK4Cookie(VISITOR_STATUS_KEY, visitorStatus, SESSION_TIMEOUT_SECONDS);
  }
  return sessionId;
}

function getK4CookieDomainAttr(): string {
  if (typeof window === 'undefined') return '';
  return window.location.hostname.toLowerCase().endsWith('k4studios.com')
    ? '; Domain=.k4studios.com'
    : '';
}

function setK4Cookie(name: string, value: string, maxAgeSeconds?: number): void {
  if (typeof document === 'undefined') return;
  const maxAgeAttr = typeof maxAgeSeconds === 'number' ? `; Max-Age=${maxAgeSeconds}` : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; SameSite=Lax; Secure${maxAgeAttr}${getK4CookieDomainAttr()}`;
}

function safeRandomId(): string {
  try {
    const c = (globalThis as any)?.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  } catch {
    // ignore
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function isK4Debug(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).has('k4debug');
  } catch {
    return false;
  }
}

function isCrawlerLikeUserAgent(ua: string | null | undefined): boolean {
  if (!ua) return false;
  return /bot|spider|crawler|bingpreview|adidxbot|bingbot|googlebot|google-inspectiontool|duckduckbot|slurp|baiduspider|yandex|petalbot|facebookexternalhit|facebot|embedly|quora link preview|pinterest|slackbot|discordbot|telegrambot/i.test(ua);
}

function shouldSuppressClientAnalytics(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const nav = navigator as Navigator & { webdriver?: boolean };
    if (nav.webdriver) return true;
    return isCrawlerLikeUserAgent(nav.userAgent);
  } catch {
    return false;
  }
}

function resolveEndpointUrl(pathname: string): string {
  if (typeof window === 'undefined') return pathname;
  try {
    return new URL(pathname, window.location.href).href;
  } catch {
    return pathname;
  }
}

function getBuildId(): string | null {
  if (typeof window === 'undefined') return null;
  // Optional: allow build ID injection via global.
  const w = window as any;
  return typeof w.__K4_BUILD_ID === 'string' ? w.__K4_BUILD_ID : null;
}

function parseActivityTimestamp(raw: string | null): number | null {
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

// Session ID rotates after 30 minutes without a tracked event.
function getSessionId(): string {
  if (typeof window === 'undefined') return '';

  const now = Date.now();
  if (shouldRotateSessionForProdEntry()) {
    return persistSessionId(safeRandomId(), now, true);
  }

  let storedSessionId: string | null = null;
  let storedLastActivity: number | null = null;
  try {
    storedSessionId = sessionStorage.getItem(SESSION_ID_KEY);
    storedLastActivity = parseActivityTimestamp(sessionStorage.getItem(SESSION_LAST_ACTIVITY_KEY));
  } catch {
    // ignore
  }

  const sessionId = getCookie('k4_sid') || storedSessionId || inMemorySessionId;
  const lastActivity = parseActivityTimestamp(getCookie('k4_session_last_activity')) || storedLastActivity || inMemorySessionLastActivity;

  // Accept a legacy session with no activity marker once, then begin rolling expiry.
  if (sessionId && (lastActivity === null || now - lastActivity <= SESSION_TIMEOUT_MS)) {
    return persistSessionId(sessionId, now);
  }

  return persistSessionId(safeRandomId(), now, true);
}

// Event order counter - increments per session to track event sequence
function getNextEventOrder(): number {
  if (typeof window === 'undefined') return 0;

  try {
    const current = parseInt(sessionStorage.getItem('k4_event_order') || '0', 10);
    const next = current + 1;
    sessionStorage.setItem('k4_event_order', next.toString());
    return next;
  } catch {
    return 0;
  }
}

// Read cookies written by the browser-side bridge.
// Public HTML responses no longer persist referrer or visitor identity server-side.
function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? match[2] : null;
}

function getVisitorId(): string {
  if (typeof window === 'undefined') return '';

  const cookieVisitorId = getCookie('k4_vid');
  if (cookieVisitorId) {
    inMemoryVisitorId = cookieVisitorId;
    try {
      (window as any)[VISITOR_WINDOW_KEY] = cookieVisitorId;
      localStorage.setItem(VISITOR_STORAGE_KEY, cookieVisitorId);
    } catch {
      // ignore
    }
    return cookieVisitorId;
  }

  const globalVisitorId = typeof (window as any)[VISITOR_WINDOW_KEY] === 'string'
    ? String((window as any)[VISITOR_WINDOW_KEY])
    : '';
  if (globalVisitorId) {
    inMemoryVisitorId = globalVisitorId;
    try {
      setK4Cookie('k4_vid', globalVisitorId, 31536000);
    } catch {
      // ignore
    }
    return globalVisitorId;
  }

  try {
    const storedVisitorId = localStorage.getItem(VISITOR_STORAGE_KEY) || '';
    if (storedVisitorId) {
      inMemoryVisitorId = storedVisitorId;
      (window as any)[VISITOR_WINDOW_KEY] = storedVisitorId;
      try {
        setK4Cookie('k4_vid', storedVisitorId, 31536000);
      } catch {
        // ignore
      }
      return storedVisitorId;
    }
  } catch {
    // ignore
  }

  if (!inMemoryVisitorId) {
    inMemoryVisitorId = safeRandomId();
    visitorCreatedBeforeSession = true;
    inMemoryVisitorStatus = 'new';
    // Preserve first-visit evidence even if another bootstrap reads the newly
    // minted visitor ID before the first session is initialized.
    try {
      sessionStorage.setItem(VISITOR_STATUS_KEY, 'new');
    } catch {
      // ignore
    }
    setK4Cookie(VISITOR_STATUS_KEY, 'new', SESSION_TIMEOUT_SECONDS);
  }

  try {
    (window as any)[VISITOR_WINDOW_KEY] = inMemoryVisitorId;
    localStorage.setItem(VISITOR_STORAGE_KEY, inMemoryVisitorId);
  } catch {
    // ignore
  }

  try {
    setK4Cookie('k4_vid', inMemoryVisitorId, 31536000);
  } catch {
    // ignore
  }

  return inMemoryVisitorId;
}

function getVisitorStatus(): 'new' | 'returning' | null {
  let value = getCookie(VISITOR_STATUS_KEY);
  if (!value) {
    try {
      value = sessionStorage.getItem(VISITOR_STATUS_KEY);
    } catch {
      // ignore
    }
  }
  return value === 'new' || value === 'returning' ? value : inMemoryVisitorStatus;
}

type ClarityFn = (...args: any[]) => void;

function getClarity(): ClarityFn | null {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  const c = w.clarity;
  return typeof c === 'function' ? (c as ClarityFn) : null;
}

function syncClarityIdentity(): void {
  // Best-effort only: never throw and never block event delivery.
  try {
    const clarity = getClarity();
    if (!clarity) return;

    const sessionId = getSessionId();
    if (!sessionId) return;

    const key = `k4_clarity_identified_${sessionId}`;
    try {
      if (sessionStorage.getItem(key) === '1') return;
    } catch {
      // ignore
    }

    const visitorId = getVisitorId();
    const userId = visitorId || sessionId;

    // Clarity API: identify(userId, sessionId, pageId?)
    clarity('identify', userId, sessionId, window.location.pathname);
    // Also attach as custom properties for easy filtering.
    clarity('set', 'k4_session_id', sessionId);
    if (visitorId) clarity('set', 'k4_vid', visitorId);

    try {
      sessionStorage.setItem(key, '1');
    } catch {
      // ignore
    }
  } catch {
    // ignore
  }
}

// Get the session entry referrer without relying on server-set document cookies.
// Session storage is the durable source for the current tab; document.referrer
// seeds it on the first page load.
function getEntryReferrer(): string | null {
  if (typeof window === 'undefined') return null;

  try {
    // Use cached sessionStorage value when available so later events retain the
    // original source without confusing it with the immediate document referrer.
    const cached = sessionStorage.getItem(ENTRY_REFERRER_KEY);
    if (cached !== null) {
      return cached || null;
    }

    const entryReferrer = document.referrer || '';
    sessionStorage.setItem(ENTRY_REFERRER_KEY, entryReferrer);
    return entryReferrer || null;
  } catch {
    return document.referrer || null;
  }
}

interface CampaignAttribution {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
}

function getCampaignAttribution(): CampaignAttribution {
  const empty: CampaignAttribution = {
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
    utm_content: null,
    utm_term: null
  };
  if (typeof window === 'undefined') return empty;

  try {
    const cached = sessionStorage.getItem(CAMPAIGN_ATTRIBUTION_KEY);
    if (cached) {
      return { ...empty, ...JSON.parse(cached) };
    }

    const params = new URLSearchParams(window.location.search);
    const current: CampaignAttribution = {
      utm_source: params.get('utm_source'),
      utm_medium: params.get('utm_medium'),
      utm_campaign: params.get('utm_campaign'),
      utm_content: params.get('utm_content'),
      utm_term: params.get('utm_term')
    };
    const hasCurrentCampaign = Object.values(current).some(Boolean);
    if (hasCurrentCampaign) {
      sessionStorage.setItem(CAMPAIGN_ATTRIBUTION_KEY, JSON.stringify(current));
      return current;
    }

    return empty;
  } catch {
    return empty;
  }
}

function getPreviousPage(): string | null {
  try {
    return sessionStorage.getItem(PREVIOUS_PAGE_KEY);
  } catch {
    return null;
  }
}

function rememberPage(pagePath: string): void {
  try {
    sessionStorage.setItem(PREVIOUS_PAGE_KEY, pagePath);
  } catch {
    // ignore
  }
}

function getNavigationType(): string | null {
  try {
    const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return entry?.type || null;
  } catch {
    return null;
  }
}

function getAttributionPayload() {
  const entryReferrer = getEntryReferrer();
  return {
    referrer: entryReferrer,
    entry_referrer: entryReferrer,
    document_referrer: (typeof document !== 'undefined') ? (document.referrer || null) : null,
    previous_page: getPreviousPage(),
    navigation_type: getNavigationType(),
    page_instance_id: PAGE_INSTANCE_ID,
    ...getCampaignAttribution()
  };
}

interface TrackContext {
  collectionControl?: Record<string, unknown>;
  cartImageIds?: string[];
  galleryId?: string | null;
  imageId?: string | null;
  sourceLayer?: string | null;
  pageType?: 'landing' | 'gallery' | 'image' | 'other';
  theme?: string | null;
  trigger?: string | null;
}

interface ActionPixelContext {
  galleryId?: string | null;
  sourceLayer?: string | null;
  pageType?: 'landing' | 'gallery' | 'image' | 'other';
  theme?: string | null;
  trigger?: string | null;
  pixelType?: 'action' | 'image' | 'page';
}

const PIXEL_ENDPOINT = `${EDGE_ANALYTICS_ORIGIN}/_state`;
const DEFAULT_PIXEL_LAYER_BY_ACTION: Record<string, string> = {
  chapter_view: 'sister_pixel_v1',
  xl_zoom: 'zoom_pixel_v1',
  zoom_open: 'zoom_pixel_v1',
  grid_open: 'grid_open_pixel_v1',
  theme_grid_open: 'theme_grid_open_pixel_v1',
  grid_image_click: 'grid_image_click_pixel_v1',
  theme_grid_image_click: 'theme_grid_image_click_pixel_v1',
  grid_show_more: 'grid_show_more_pixel_v1',
  grid_show_previous: 'grid_show_previous_pixel_v1',
  cowboy_jump: 'cowboy_jump_pixel_v1',
  picture_shows_jump: 'picture_shows_jump_pixel_v1',
  order_clicked: 'order_clicked_pixel_v1',
  order_submitted: 'order_submitted_pixel_v1',
  order_smugmug_clicked: 'order_smugmug_clicked_pixel_v1',
  order_email_clicked: 'order_email_clicked_pixel_v1',
  series_info: 'series_info_pixel_v1',
  more_info_open: 'more_info_open_pixel_v1',
  sister_image_click: 'sister_image_click_pixel_v1',
  slideshow_start: 'slideshow_start_pixel_v1',
  nav_prev: 'chapter_nav_prev_pixel_v1',
  nav_next: 'chapter_nav_next_pixel_v1',
  slideshow_nav_prev: 'slideshow_nav_prev_pixel_v1',
  slideshow_nav_next: 'slideshow_nav_next_pixel_v1',
  browse_all_open: 'browse_all_open_pixel_v1',
  browse_all_image_click: 'browse_all_image_click_pixel_v1',
  gallery_hero_click: 'gallery_hero_click_pixel_v1',
  gallery_preview_click: 'gallery_preview_click_pixel_v1',
  gallery_explore_click: 'gallery_explore_click_pixel_v1',
  gallery_landing_view: 'gallery_landing_view_pixel_v1',
  exit_to_gallery: 'exit_to_gallery_pixel_v1',
  site_content_view: 'site_content_view_pixel_v1',
  scroll_25: 'scroll_25_pixel_v1',
  scroll_50: 'scroll_50_pixel_v1',
  scroll_75: 'scroll_75_pixel_v1',
  scroll_100: 'scroll_100_pixel_v1',
  collector_notes_open: 'collector_notes_open_pixel_v1',
  guide_open: 'guide_open_pixel_v1',
  guide_close: 'guide_close_pixel_v1',
  guide_done: 'guide_done_pixel_v1',
  guide_click_outside: 'guide_click_outside_pixel_v1',
};

const inflightActionPixels: HTMLImageElement[] = [];
const recentTrackEventTs = new Map<string, number>();
const recentActionPixelTs = new Map<string, number>();
const TRACK_EVENT_DEDUPE_WINDOW_MS = 2500;
const ACTION_PIXEL_DEDUPE_WINDOW_MS = 2500;
const SESSION_FUNNEL_EVENTS = new Set([
  'native_cart_add',
  'native_cart_view',
  'native_checkout_start',
  'native_checkout_quote',
  'native_payment_start',
  'native_order_complete'
]);
const SKIP_NEXT_GALLERY_LANDING_KEY = 'k4_skip_next_gallery_landing';
const SKIP_NEXT_GALLERY_LANDING_TTL_MS = 12000;
const EVENT_SAMPLE_RATES: Record<string, number> = {
  site_content_view: 0.5
};
const ENABLE_REDUNDANT_PIXEL_PARITY = false;

function markSkipNextGalleryLanding(galleryId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(
      SKIP_NEXT_GALLERY_LANDING_KEY,
      JSON.stringify({
        at: Date.now(),
        galleryId: galleryId || null
      })
    );
  } catch {
    // ignore
  }
}

function shouldSkipNextGalleryLanding(galleryId?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = sessionStorage.getItem(SKIP_NEXT_GALLERY_LANDING_KEY);
    if (!raw) return false;

    const parsed = JSON.parse(raw) as { at?: number; galleryId?: string | null };
    const createdAt = typeof parsed.at === 'number' ? parsed.at : 0;
    const ageMs = Date.now() - createdAt;
    if (!createdAt || ageMs > SKIP_NEXT_GALLERY_LANDING_TTL_MS) {
      sessionStorage.removeItem(SKIP_NEXT_GALLERY_LANDING_KEY);
      return false;
    }

    const expectedGalleryId = parsed.galleryId || null;
    const incomingGalleryId = galleryId || null;
    if (expectedGalleryId && incomingGalleryId !== expectedGalleryId) {
      return false;
    }

    sessionStorage.removeItem(SKIP_NEXT_GALLERY_LANDING_KEY);
    return true;
  } catch {
    return false;
  }
}

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function shouldSampleOutEvent(event: string, key: string): boolean {
  const rate = EVENT_SAMPLE_RATES[event];
  if (typeof rate !== 'number' || rate >= 1) return false;
  if (rate <= 0) return true;
  const bucket = stableHash(`${event}|${key}`) / 4294967295;
  return bucket > rate;
}

function shouldDropBurstDuplicate(
  memory: Map<string, number>,
  key: string,
  ttlMs: number
): boolean {
  const now = Date.now();
  const last = memory.get(key) || 0;
  if (now - last < ttlMs) return true;

  memory.set(key, now);

  if (memory.size > 500) {
    const cutoff = now - ttlMs * 4;
    for (const [existingKey, timestamp] of memory.entries()) {
      if (timestamp < cutoff) memory.delete(existingKey);
    }
  }

  return false;
}

type SendOutcome = {
  send_method: 'sendBeacon' | 'fetch';
  fetch_keepalive?: boolean;
  fetch_cache?: 'no-store' | 'default';
  endpoint_resolved_url: string;
  attempted: boolean;
  beacon_ok?: boolean;
  response_status?: number;
  redirected?: boolean;
  response_url?: string;
};

function isSameOriginUrl(url: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function sendTrackingPayload(payloadJson: string, debugLabel?: string): void {
  if (typeof window === 'undefined') return;
  if (shouldSuppressClientAnalytics()) return;

  const debug = isK4Debug();
  const endpointResolved = resolveEndpointUrl(TRACK_ENDPOINT);
  const sameOriginEndpoint = isSameOriginUrl(endpointResolved);

  const logDebug = (outcome: SendOutcome) => {
    if (!debug) return;
    // Intentionally console-only; avoids perturbing event delivery.
    console.log('[k4] delivery', {
      label: debugLabel || null,
      host: window.location.host,
      href: window.location.href,
      referrer: document.referrer || null,
      ...outcome
    });
  };

  const sendViaFetch = () => fetch(TRACK_ENDPOINT, {
    method: 'POST',
    body: payloadJson,
    headers: { 'Content-Type': debugLabel === 'collection_control' || ARMATURE_EVENT_TYPES.includes(debugLabel || '') ? 'text/plain;charset=UTF-8' : 'application/json' },
    keepalive: true,
    cache: 'no-store',
    mode: 'cors',
    credentials: 'include'
  })
    .then((res) => {
      logDebug({
        send_method: 'fetch',
        fetch_keepalive: true,
        fetch_cache: 'no-store',
        endpoint_resolved_url: endpointResolved,
        attempted: true,
        response_status: res.status,
        redirected: res.redirected,
        response_url: res.url
      });
    })
    .catch(() => {
      logDebug({
        send_method: 'fetch',
        fetch_keepalive: true,
        fetch_cache: 'no-store',
        endpoint_resolved_url: endpointResolved,
        attempted: true
      });
    });

  // Cross-origin analytics writes are more reliable with keepalive fetch.
  // sendBeacon can silently fail there and previously had no fallback.
  if (sameOriginEndpoint && navigator.sendBeacon) {
    const blob = new Blob([payloadJson], { type: 'text/plain;charset=UTF-8' });
    const ok = navigator.sendBeacon(TRACK_ENDPOINT, blob);
    logDebug({
      send_method: 'sendBeacon',
      endpoint_resolved_url: endpointResolved,
      attempted: true,
      beacon_ok: ok
    });
    if (ok) return;
  }

  sendViaFetch();
}

function shouldSkipDuplicateEvent(event: string, context: TrackContext, pagePath: string): boolean {
  if (SESSION_FUNNEL_EVENTS.has(event)) {
    const key = `k4_dedupe_${event}`;
    if (sessionStorage.getItem(key)) return true;
    sessionStorage.setItem(key, String(Date.now()));
    return false;
  }

  // Only dedupe events where accidental double-firing is common.
  // chapter_view: dedupe for the ENTIRE session (same image = 1 view per session)
  // gallery_view: dedupe for the ENTIRE session (same gallery = 1 view per session)
  if (event !== 'chapter_view' && event !== 'qualified_chapter_view' && event !== 'gallery_view') return false;

  // gallery_view dedupes on galleryId; chapter-style events dedupe on imageId
  const dedupId = event === 'gallery_view'
    ? (context.galleryId || getGalleryIdFromPath(pagePath))
    : (context.imageId || getImageIdFromPath(pagePath));
  if (!dedupId) return false;

  const key = `k4_dedupe_${event}_${dedupId}`;
  const now = Date.now();
  const last = parseInt(sessionStorage.getItem(key) || '0', 10);

  if (event === 'chapter_view' || event === 'qualified_chapter_view' || event === 'gallery_view') {
    // Session-scoped: once viewed, don't log it again this session
    if (last) return true;
    sessionStorage.setItem(key, String(now));
    return false;
  }

  sessionStorage.setItem(key, String(now));
  return false;
}

/**
 * Track a user interaction event
 * 
 * @param event - Event name (e.g., 'nav_next', 'grid_open', 'cowboy_jump')
 * @param context - Optional context about the gallery/image/page
 * 
 * Event names:
 * - Entry: cowboy_jump, gallery_hero_click, gallery_explore_click, gallery_preview_click
 * - Navigation: nav_next, nav_prev
 * - Actions: grid_open, more_info_open, collector_notes_open
 * - Other: sister_image_click, slideshow_start, guide_open
 */
export function trackEvent(event: string, context: TrackContext = {}): void {
  // Skip if SSR
  if (typeof window === 'undefined') return;
  if (shouldSuppressClientAnalytics()) return;

  try {

  // Capture current page path
  const pagePath = window.location.pathname;
  const sessionId = getSessionId();
  const attribution = getAttributionPayload();
  if (event === 'collection_control') {
    // A prior /all URL can contain a title query. Keep attribution without it.
    for (const key of ['referrer', 'entry_referrer', 'document_referrer', 'previous_page'] as const) {
      const value = attribution[key];
      if (!value) continue;
      try {
        const url = new URL(value, window.location.origin);
        url.search = ''; url.hash = '';
        attribution[key] = value.startsWith('/') ? url.pathname : url.href;
      } catch { attribution[key] = null; }
    }
  }

  // Robust defaults: infer context from URL if caller didn't pass it.
  const inferredImageId = context.imageId ?? getImageIdFromPath(pagePath);
  const inferredGalleryId = context.galleryId ?? getGalleryIdFromPath(pagePath);
  const inferredPageType: TrackContext['pageType'] = context.pageType ?? (
    inferredImageId ? 'image'
      : inferredGalleryId ? 'gallery'
        : (pagePath === '/' || pagePath === '') ? 'landing'
          : 'other'
  );

  if (event === 'exit_to_gallery') {
    markSkipNextGalleryLanding(inferredGalleryId);
  }

  // Prevent accidental double-counting
  if (shouldSkipDuplicateEvent(event, context, pagePath)) return;

  const sampleKey = [
    getSessionId(),
    inferredImageId || '',
    inferredGalleryId || '',
    inferredPageType || '',
    pagePath
  ].join('|');

  if (shouldSampleOutEvent(event, sampleKey)) {
    return;
  }

  const burstKey = [
    event,
    inferredImageId || '',
    inferredGalleryId || '',
    inferredPageType || '',
    context.trigger || '',
    pagePath
  ].join('|');

  if (event !== 'collection_control' && shouldDropBurstDuplicate(recentTrackEventTs, burstKey, TRACK_EVENT_DEDUPE_WINDOW_MS)) {
    return;
  }

  const cartImageIds = Array.isArray(context.cartImageIds)
    ? [...new Set(context.cartImageIds.filter(id => typeof id === 'string' && /^i-[a-zA-Z0-9_-]{1,80}$/.test(id)))].slice(0, 50)
    : [];
  const eventTsMs = Date.now();
  const eventOrder = getNextEventOrder();
  const collectionControl = event === 'collection_control'
    ? normalizeCollectionControl({ ...context.collectionControl, eventTsMs, eventOrder }) : null;
  if (event === 'collection_control' && !collectionControl) return;
  const payload = JSON.stringify({
    session_id: sessionId,
    visitor_id: getVisitorId() || null,
    visitor_status: getVisitorStatus(),
    event,
    gallery_id: inferredGalleryId || null,
    image_id: event.startsWith('native_') && cartImageIds.length
      ? `cart:${cartImageIds.join(',')}` : (inferredImageId || null),
    source_layer: context.sourceLayer || null,
    page_type: inferredPageType || null,
    theme: context.theme || null,
    trigger: context.trigger || null,
    ...attribution,
    page_path: pagePath,
    host: (typeof window !== 'undefined') ? window.location.host : null,
    build: getBuildId(),
    event_ts_ms: eventTsMs,
    event_order: eventOrder,
    ...(collectionControl ? { collection_control: collectionControl } : {})
  });

  sendTrackingPayload(payload, event);
  if (event === 'page_view') {
    rememberPage(pagePath);
  }

  } catch (e) {
    if (isK4Debug()) {
      console.error('[k4] trackEvent failed', {
        event,
        href: (typeof window !== 'undefined') ? window.location.href : null,
        message: (e as any)?.message || String(e)
      });
    }
  }
}

// All OIM-1 logo locations share one concept-interest action.
export function trackOimOpen(imageId: string | null = null): void {
  trackEvent('oim_info_open', {
    imageId,
    sourceLayer: 'oim_info_open_v1',
    trigger: 'oim_logo',
  });
}

export function emitActionPixel(action: string, imageId: string | null = null, context: ActionPixelContext = {}): void {
  if (typeof window === 'undefined') return;
  if (shouldSuppressClientAnalytics()) return;

  try {
    const pixelType = context.pixelType || 'action';
    if (!ENABLE_REDUNDANT_PIXEL_PARITY && pixelType !== 'image') {
      return;
    }

    const pagePath = window.location.pathname;
    const inferredImageId = imageId ?? getImageIdFromPath(pagePath);
    const inferredGalleryId = context.galleryId ?? getGalleryIdFromPath(pagePath);
    if (!inferredImageId && (inferredGalleryId === '/' || inferredGalleryId === '')) {
      return;
    }
    const inferredPageType: ActionPixelContext['pageType'] = context.pageType ?? (
      inferredImageId ? 'image'
        : inferredGalleryId ? 'gallery'
          : (pagePath === '/' || pagePath === '') ? 'landing'
            : 'other'
    );

    const layer = context.sourceLayer || DEFAULT_PIXEL_LAYER_BY_ACTION[action] || `${action}_pixel_v1`;
    const params = new URLSearchParams({
      t: pixelType,
      e: action,
      v: String(Date.now())
    });
    const sid = getSessionId();
    const visitorId = getVisitorId();
    if (sid) params.set('sid', sid);
    if (visitorId) params.set('vid', visitorId);
    if (window.location.pathname) params.set('path', window.location.pathname);

    if (inferredImageId) params.set('id', inferredImageId);
    if (inferredGalleryId) params.set('g', inferredGalleryId);
    if (inferredPageType) params.set('pt', inferredPageType);
    if (layer) params.set('sl', layer);
    if (context.theme) params.set('th', String(context.theme));
    if (context.trigger) params.set('tr', String(context.trigger));

    const sampleKey = [
      getSessionId(),
      inferredImageId || '',
      inferredGalleryId || '',
      inferredPageType || '',
      layer || '',
      context.trigger || '',
      pixelType,
      window.location.pathname
    ].join('|');

    if (shouldSampleOutEvent(action, sampleKey)) {
      return;
    }

    const burstKey = [
      action,
      inferredImageId || '',
      inferredGalleryId || '',
      inferredPageType || '',
      layer || '',
      context.trigger || '',
      pixelType
    ].join('|');

    if (shouldDropBurstDuplicate(recentActionPixelTs, burstKey, ACTION_PIXEL_DEDUPE_WINDOW_MS)) {
      return;
    }

    const pixelUrl = `${PIXEL_ENDPOINT}?${params.toString()}`;

    // Navigation-bound clicks can abort image-based pixels before they leave the page.
    // Prefer keepalive fetch for action/page pixels, and fall back to image beacons.
    if (pixelType !== 'image' && typeof fetch === 'function') {
      fetch(pixelUrl, {
        method: 'GET',
        keepalive: true,
        cache: 'no-store',
        credentials: 'include'
      }).catch(() => {
        const img = new Image();
        img.referrerPolicy = 'same-origin';
        inflightActionPixels.push(img);
        img.onload = img.onerror = () => {
          const idx = inflightActionPixels.indexOf(img);
          if (idx >= 0) inflightActionPixels.splice(idx, 1);
        };
        img.src = pixelUrl;
      });
      return;
    }

    const img = new Image();
    img.referrerPolicy = 'same-origin';
    inflightActionPixels.push(img);
    img.onload = img.onerror = () => {
      const idx = inflightActionPixels.indexOf(img);
      if (idx >= 0) inflightActionPixels.splice(idx, 1);
    };
    img.src = pixelUrl;
  } catch (e) {
    if (isK4Debug()) {
      console.error('[k4] emitActionPixel failed', {
        action,
        href: (typeof window !== 'undefined') ? window.location.href : null,
        message: (e as any)?.message || String(e)
      });
    }
  }
}

// Expose trackEvent globally for use in Astro components via onclick
if (typeof window !== 'undefined') {
  (window as any).k4track = trackEvent;
  (window as any).k4emitActionPixel = emitActionPixel;
  (window as any).k4ShouldSuppressAnalytics = shouldSuppressClientAnalytics;
  (window as any).k4getVisitorId = getVisitorId;
}

/**
 * Track a page view - call this on page load to record all page visits
 * Also initializes scroll depth tracking and updates page context for session exit
 */
export function trackPageView(): void {
  if (shouldSuppressClientAnalytics()) return;

  const debug = isK4Debug();
  if (debug) {
    console.log('[k4] bootstrap', {
      href: window.location.href,
      host: window.location.host,
      ts: Date.now(),
      build: getBuildId(),
      endpoint: resolveEndpointUrl(TRACK_ENDPOINT)
    });
    // Debug-only server beacon proving bootstrap executed.
    trackEvent('k4_debug_bootstrap', { pageType: 'other', trigger: 'bootstrap' });
  }

  // Best-effort correlation: tag Clarity with our IDs.
  // Ensure a stable visitor cookie exists before the first JS/pixel write.
  getVisitorId();
  syncClarityIdentity();

  trackEvent('page_view');

  // Retry once shortly after first beacon so k4_vid cookie
  // (minted server-side on /__k4e) can be picked up.
  setTimeout(syncClarityIdentity, 1500);
  // Clarity itself is loaded after window load + 2s, so also
  // retry later to ensure the API exists.
  setTimeout(syncClarityIdentity, 4500);
  setTimeout(syncClarityIdentity, 9000);

  // Fire derived view beacons based on the current URL.
  // This is important because parts of the site navigate via history.pushState
  // and do not reload, so view events must be tied to URL changes.
  trackDerivedViewsFromLocation();
  emitPagePixel('page_load');
  emitSiteContentPagePixel('page_load');

  // Update page context for session exit tracking
  updatePageContext();

  // Install SPA navigation hooks once (pushState/replaceState/popstate)
  // so page/image views track even without full reload.
  installNavigationTracking();

  // Pre-nav click capture for image links (covers full-nav and fast transitions)
  installPreNavImageLinkTracking();
  
  // Initialize scroll depth tracking (main site pages only; excludes galleries/images)
  initScrollDepthTracking();
}

// ==========================================
// SPA NAVIGATION TRACKING
// ==========================================

let navTrackingInstalled = false;
let lastTrackedPath: string | null = null;
let lastPagePixelPath: string | null = null;
let lastChapterPixelKey: string | null = null;

export function emitChapterViewPixel(imageId: string | null, context: ActionPixelContext = {}): void {
  if (typeof window === 'undefined') return;
  if (!imageId) return;

  const pagePath = window.location.pathname;
  const pixelKey = `${pagePath}|${imageId}`;
  if (lastChapterPixelKey === pixelKey) return;
  lastChapterPixelKey = pixelKey;

  emitActionPixel('chapter_view', imageId, {
    galleryId: context.galleryId,
    sourceLayer: context.sourceLayer || 'sister_pixel_v1',
    trigger: context.trigger || 'chapter_view',
    pageType: context.pageType || 'image',
    pixelType: context.pixelType || 'image'
  });
}

function trackDerivedViewsFromLocation(): void {
  if (typeof window === 'undefined') return;
  // CRITICAL GUARDRAIL: prevent duplicate fires when UI state changes
  // cause minor history updates or navigation hooks to re-run.
  if (lastTrackedPath === location.pathname) return;
  lastTrackedPath = location.pathname;

  const path = window.location.pathname;
  const isCollectionAllPage = /\/all\/?$/i.test(path);

  const imageId = getImageIdFromPath(path);
  if (imageId) {
    const galleryId = getGalleryIdFromPath(path);
    trackEvent('chapter_view', { imageId, galleryId, pageType: 'image', trigger: 'derived_location' });
    emitChapterViewPixel(imageId, {
      galleryId,
      pageType: 'image',
      trigger: 'derived_location'
    });
    if (isK4Debug()) {
      trackEvent('k4_debug_chapter_emit', { imageId, pageType: 'image', trigger: 'derived_location' });
    }
    return;
  }

  // Commercial /all collection pages are catalog pages, not leaf gallery
  // landing pages. They already emit page_view/page_pixel and should not
  // inflate gallery_landing_view.
  if (isCollectionAllPage) {
    return;
  }

  const galleryId = getGalleryIdFromPath(path);
  if (galleryId) {
    if (shouldSkipNextGalleryLanding(galleryId)) {
      return;
    }

    trackEvent('gallery_view', { galleryId, pageType: 'gallery' });
    emitActionPixel('gallery_landing_view', null, {
      galleryId,
      pageType: 'gallery',
      sourceLayer: 'gallery_landing_view_pixel_v1',
      trigger: 'derived_location'
    });
  }
}

function emitPagePixel(trigger: string): void {
  if (typeof window === 'undefined') return;
  const path = window.location.pathname;
  if (lastPagePixelPath === path) return;
  lastPagePixelPath = path;

  const imageId = getImageIdFromPath(path);
  const galleryId = getGalleryIdFromPath(path);
  const pageType: ActionPixelContext['pageType'] = imageId
    ? 'image'
    : galleryId
      ? 'gallery'
      : (path === '/' || path === '')
        ? 'landing'
        : 'other';

  emitActionPixel('page_view', imageId, {
    galleryId,
    pageType,
    pixelType: 'page',
    sourceLayer: 'page_pixel_v1',
    trigger
  });
}

function installNavigationTracking(): void {
  if (typeof window === 'undefined') return;
  if (navTrackingInstalled) return;
  navTrackingInstalled = true;

  const onNav = (trigger: TrackContext['trigger']) => {
    // CRITICAL GUARDRAIL: do not re-track if path did not change
    if (lastTrackedPath === location.pathname) return;
    // Flush the previous page before assigning a fresh page instance and timer.
    updatePageContext();
    // Treat SPA navigation like a page view for context + view beacons.
    trackEvent('page_view', { trigger });
    trackDerivedViewsFromLocation();
    emitPagePixel(trigger || 'nav');
    emitSiteContentPagePixel(trigger || 'nav');
    initScrollDepthTracking();
  };

  // back/forward
  window.addEventListener('popstate', () => onNav('popstate'));

  // patch pushState/replaceState
  const historyObj = window.history as History & {
    __k4Patched?: 1;
    __k4PushState?: History['pushState'];
    __k4ReplaceState?: History['replaceState'];
  };
  if (!historyObj.__k4Patched) {
    historyObj.__k4Patched = 1;
    historyObj.__k4PushState = historyObj.pushState;
    historyObj.__k4ReplaceState = historyObj.replaceState;

    historyObj.pushState = function (...args) {
      const ret = (historyObj.__k4PushState as any)!.apply(this, args as any);
      queueMicrotask(() => onNav('pushstate'));
      return ret;
    };
    historyObj.replaceState = function (...args) {
      const ret = (historyObj.__k4ReplaceState as any)!.apply(this, args as any);
      queueMicrotask(() => onNav('replacestate'));
      return ret;
    };
  }
}

// ==========================================
// PRE-NAV IMAGE LINK TRACKING
// ==========================================

let preNavClickInstalled = false;

function installPreNavImageLinkTracking(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (preNavClickInstalled) return;
  preNavClickInstalled = true;

  document.addEventListener(
    'click',
    (e) => {
      try {
        // Only left-click without modifiers.
        if (e.defaultPrevented) return;
        if (e.button !== 0) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

        const target = e.target as Element | null;
        const a = target?.closest?.('a[href]') as HTMLAnchorElement | null;
        if (!a) return;
        if (a.target && a.target !== '_self') return;
        if (a.hasAttribute('download')) return;

        const href = a.getAttribute('href');
        if (!href) return;

        const url = new URL(href, window.location.href);
        if (url.origin !== window.location.origin) return;

        const imageId = getImageIdFromPath(url.pathname);
        const galleryId = getGalleryIdFromPath(url.pathname);

        if (imageId) {
          const sourceGalleryId = getGalleryIdFromPath(window.location.pathname);
          const isSpecificCatalogClick =
            Boolean(a.closest('[data-collection-image-link]')) ||
            Boolean(a.closest('[data-context-image-link]'));

          if (isSpecificCatalogClick) {
            const catalogGalleryId = sourceGalleryId || galleryId;
            trackEvent('browse_all_image_click', {
              imageId,
              galleryId: catalogGalleryId,
              pageType: 'image',
              trigger: 'commercial_collection_grid',
              sourceLayer: 'commercial_collection_all_page'
            });
            emitActionPixel('browse_all_image_click', imageId, {
              galleryId: catalogGalleryId,
              sourceLayer: 'browse_all_image_click_pixel_v1',
              pageType: 'image',
              trigger: 'commercial_collection_grid'
            });
          }

          // Emit before navigation completes (protects against unload drops).
          trackEvent('chapter_view', {
            imageId,
            galleryId: galleryId || sourceGalleryId,
            pageType: 'image',
            trigger: 'internal_link_click'
          });

          // Site/article/gallery preview image links did not always have a component-level
          // click signal. Keep catalog grids on their more specific browse_all event.
          if (!isSpecificCatalogClick) {
            trackEvent('gallery_preview_click', {
              imageId,
              galleryId: galleryId || sourceGalleryId,
              pageType: 'image',
              trigger: 'internal_image_link_click',
              sourceLayer: 'global_pre_nav_link_capture'
            });
            emitActionPixel('gallery_preview_click', imageId, {
              galleryId: galleryId || sourceGalleryId,
              pageType: 'image',
              trigger: 'internal_image_link_click',
              sourceLayer: 'global_gallery_preview_click_pixel_v1'
            });
          }

          if (isK4Debug()) {
            trackEvent('k4_debug_chapter_emit', { imageId, pageType: 'image', trigger: 'internal_link_click' });
          }
          return;
        }

        if (galleryId) {
          trackEvent('gallery_explore_click', {
            galleryId,
            pageType: 'gallery',
            trigger: 'internal_gallery_link_click',
            sourceLayer: 'global_pre_nav_link_capture'
          });
          emitActionPixel('gallery_explore_click', null, {
            galleryId,
            pageType: 'gallery',
            trigger: 'internal_gallery_link_click',
            sourceLayer: 'global_gallery_explore_click_pixel_v1'
          });
        }
      } catch {
        // never break navigation
      }
    },
    true
  );
}

function emitSiteContentPagePixel(trigger: string): void {
  if (typeof window === 'undefined') return;

  const path = window.location.pathname;
  const imageId = getImageIdFromPath(path);
  const galleryId = getGalleryIdFromPath(path);

  if (imageId || galleryId) return;

  emitActionPixel('site_content_view', null, {
    sourceLayer: 'site_content_view_pixel_v1',
    pageType: path === '/' ? 'landing' : 'other',
    pixelType: 'page',
    trigger
  });
}

// ==========================================
// SESSION EXIT TRACKING
// ==========================================
// Track where users leave the site (which page ends their session)

// Store current page context for session exit
let currentPageContext: {
  pageType: 'image' | 'gallery' | 'landing' | 'other';
  galleryId: string | null;
  imageId: string | null;
  pagePath: string;
  sessionId: string;
  visitorId: string | null;
  startedAt: string;
} | null = null;

let sessionExitFired = false;
let engagedMs = 0;
let maxScrollDepth: number | null = null;
let pageInteractionMask = 0;
let visibleSinceMs: number | null = (typeof document !== 'undefined' && document.visibilityState !== 'hidden')
  ? Date.now()
  : null;

function captureEngagedMs(): number {
  const now = Date.now();
  if (visibleSinceMs !== null) {
    engagedMs += Math.max(0, now - visibleSinceMs);
    visibleSinceMs = null;
  }
  return Math.round(engagedMs);
}

function buildPageLifecyclePayload(event: 'page_engagement' | 'session_exit'): string | null {
  if (!currentPageContext) return null;
  return JSON.stringify({
    session_id: currentPageContext.sessionId,
    visitor_id: currentPageContext.visitorId,
    event,
    gallery_id: currentPageContext.galleryId,
    image_id: currentPageContext.imageId,
    page_type: currentPageContext.pageType,
    page_path: currentPageContext.pagePath,
    engaged_ms: captureEngagedMs(),
    engagement_meta: {
      version: 1,
      startedAt: currentPageContext.startedAt,
      scrollDepth: maxScrollDepth,
      interactionMask: pageInteractionMask
    },
    ...getAttributionPayload(),
    event_ts_ms: Date.now(),
    event_order: getNextEventOrder()
  });
}

/**
 * Update the current page context - call this on navigation
 */
export function updatePageContext(): void {
  if (typeof window === 'undefined') return;
  
  const path = window.location.pathname;
  if (currentPageContext?.pagePath === path) return;
  if (currentPageContext) {
    reportPageEngagement();
    PAGE_INSTANCE_ID = safeRandomId();
  }
  engagedMs = 0;
  maxScrollDepth = null;
  pageInteractionMask = 0;
  sessionExitFired = false;
  visibleSinceMs = document.visibilityState !== 'hidden' ? Date.now() : null;
  const imageId = getImageIdFromPath(path);
  const galleryId = getGalleryIdFromPath(path);
  
  let pageType: 'image' | 'gallery' | 'landing' | 'other' = 'other';
  if (imageId) {
    pageType = 'image';
  } else if (path.includes('/Galleries/') || path.includes('/Other/')) {
    pageType = 'gallery';
  } else if (path === '/' || path === '') {
    pageType = 'landing';
  }
  
  currentPageContext = {
    pageType,
    galleryId,
    imageId,
    pagePath: path,
    sessionId: getSessionId(),
    visitorId: getVisitorId() || null,
    startedAt: new Date().toISOString()
  };
}

/**
 * Fire session exit event - called on page unload
 */
function fireSessionExit(): void {
  if (sessionExitFired || !currentPageContext) return;
  sessionExitFired = true;

  const payload = buildPageLifecyclePayload('session_exit');
  if (payload) sendTrackingPayload(payload, 'session_exit');
}

function reportPageEngagement(): void {
  const payload = buildPageLifecyclePayload('page_engagement');
  if (payload) sendTrackingPayload(payload, 'page_engagement');
}

// Set up session exit listeners
if (typeof window !== 'undefined') {
  // Update context on initial load
  updatePageContext();
  
  // Record active time whenever the page becomes hidden. The pagehide event
  // remains the single source of the exit row, avoiding duplicate exit counts.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      reportPageEngagement();
    } else if (visibleSinceMs === null) {
      visibleSinceMs = Date.now();
    }
  });
  
  // Fallback for older browsers
  window.addEventListener('pagehide', fireSessionExit);
  window.addEventListener('pageshow', () => {
    sessionExitFired = false;
    if (document.visibilityState !== 'hidden' && visibleSinceMs === null) visibleSinceMs = Date.now();
  });
  // Keep only flags in memory, with no per-click or per-key analytics writes.
  document.addEventListener('pointerdown', (event) => {
    if (event.isTrusted) pageInteractionMask |= 1;
  }, { passive: true, capture: true });
  document.addEventListener('keydown', (event) => {
    if (event.isTrusted) pageInteractionMask |= 2;
  }, { passive: true, capture: true });
}

// ==========================================
// SCROLL DEPTH TRACKING (MAIN PAGES ONLY)
// ==========================================

let activeScrollListener: (() => void) | null = null;

/**
 * Initialize scroll depth tracking for main site pages.
 * Excludes gallery pages and image pages (the art viewer has its own interaction signals).
 */
export function initScrollDepthTracking(): void {
  if (typeof window === 'undefined') return;

  // Remove any prior listener (SPA navigation can call this multiple times)
  if (activeScrollListener) {
    window.removeEventListener('scroll', activeScrollListener);
    activeScrollListener = null;
  }

  const path = window.location.pathname;

  // Exclude art viewer pages
  const imageId = getImageIdFromPath(path);
  if (imageId) return;

  // Exclude chapter/gallery pages
  const galleryId = getGalleryIdFromPath(path);
  if (galleryId) return;

  const checkScroll = () => {
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const docHeight = document.documentElement.scrollHeight - document.documentElement.clientHeight;
    
    if (docHeight <= 0) return;
    
    const scrollPercent = Math.round(Math.max(0, Math.min(100, (scrollTop / docHeight) * 100)));
    maxScrollDepth = Math.max(maxScrollDepth ?? 0, scrollPercent);
  };
  
  // Use passive listener for performance
  activeScrollListener = checkScroll;
  window.addEventListener('scroll', activeScrollListener, { passive: true });
  
  // Check initial scroll position
  checkScroll();
}

/**
 * Helper to extract gallery ID from URL path
 * Returns FULL canonical gallery path after /Galleries/ or /Other/
 * e.g., "Painterly-Fine-Art-Photography/Facing-History/Civil-War-Portraits/Color"
 * This ensures a single identity for each gallery across all tracking paths.
 */
export function getGalleryIdFromPath(path?: string): string | null {
  const p = path || (typeof window !== 'undefined' ? window.location.pathname : '');
  
  // Only track galleries under /Galleries/ or /Other/ (but not /Other/Print-Options etc)
  const isGalleryPath = p.includes('/Galleries/') || 
    (p.includes('/Other/') && (p.includes('/Engrained') || p.includes('/Archive')));
  
  if (!isGalleryPath) return null;
  
  // Strip collection/catalog suffixes and image detail suffixes.
  // /all pages need the parent gallery context for click attribution, but
  // trackDerivedViewsFromLocation keeps them out of gallery_landing_view.
  // Handles /.../i-abc, /.../i-abc/, /.../i-abc/A, /.../i-abc/buy, etc.
  let normalized = p
    .replace(/\/all\/?$/i, '')
    .replace(/\/i-[a-zA-Z0-9_-]+(?:\/.*)?$/, '');
  
  // Strip trailing slash
  normalized = normalized.replace(/\/$/, '');
  
  // Return FULL path after /Galleries/ or /Other/
  // e.g., /Galleries/Painterly-Fine-Art-Photography/.../Color -> Painterly-Fine-Art-Photography/.../Color
  if (normalized.includes('/Galleries/')) {
    return normalized.split('/Galleries/')[1] || null;
  }
  if (normalized.includes('/Other/')) {
    return normalized.split('/Other/')[1] || null;
  }
  
  return null;
}

/**
 * Helper to extract image ID from URL path
 * e.g., /Galleries/.../Facing-History/i-2rXwHbt -> i-2rXwHbt
 */
export function getImageIdFromPath(path?: string): string | null {
  const p = path || (typeof window !== 'undefined' ? window.location.pathname : '');
  const match = p.match(/(?:^|\/)(i-[a-zA-Z0-9_-]+)(?:\/|$)/);
  return match ? match[1] : null;
}
