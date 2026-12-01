// Isolated, read-only one-image pilot. No production /img routes or acquisition hooks.
export const PILOT_ID = 'i-rTwWXgw';
export const PROFILE = 'webp-s60-m50-v1';
export const SLOTS = ['s', 'm', 'l', 'xl', 'x2'];
export const SOURCE_NAMES = { s: 'ImageSizeSmall', m: 'ImageSizeLarge', l: 'ImageSizeXLarge', xl: 'ImageSizeXLarge', x2: 'ImageSizeX2Large' };
const NO_CACHE = 'private, max-age=0, must-revalidate';

export function generationKey(checksum) {
  if (!/^[a-f0-9]{32}$/.test(checksum)) throw new Error('Invalid source checksum');
  return `generations/${PILOT_ID}/${checksum}/${PROFILE}`;
}

export function validateState(state) {
  if (state?.imageId !== PILOT_ID || !/^[a-f0-9]{32}$/.test(state.source?.checksum || '')) throw new Error('Invalid pilot registry');
  for (const slot of SLOTS) {
    const source = state.source.urls?.[slot];
    const url = new URL(source);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.smugmug.com') || url.search ||
        !url.pathname.includes(`/${PILOT_ID}/`) || /\/O\//.test(url.pathname)) throw new Error('Invalid display source');
  }
  if (state.active) {
    const prefix = generationKey(state.active.checksum) + '/';
    if (state.active.profile !== PROFILE) throw new Error('Unknown conversion profile');
    for (const slot of SLOTS) {
      const extension = slot === 's' || slot === 'm' ? 'webp' : 'jpg';
      const asset = state.active.assets?.[slot];
      if (asset?.key !== `${prefix}${slot}.${extension}` || !/^[a-f0-9]{64}$/.test(asset.sha256 || '')) throw new Error('Invalid generation assets');
    }
  }
  return state;
}

export function currentGeneration(state) {
  return state?.active?.checksum === state?.source?.checksum && state?.active?.profile === PROFILE ? state.active : null;
}

export function displayPath(state, slot) {
  if (!SLOTS.includes(slot)) throw new Error('Unknown slot');
  const format = currentGeneration(state) && (slot === 's' || slot === 'm') ? 'webp' : 'jpg';
  return `/img/${PILOT_ID}/${slot}.${format}`;
}

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

export async function servePilot(request, env, context = {}, cache = globalThis.caches?.default) {
  const expected = `Bearer ${env.PILOT_TOKEN || ''}`;
  // Hash before comparison so bearer-token length cannot affect the comparison loop.
  const digest = value => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  const [actualHash, expectedHash] = await Promise.all([digest(request.headers.get('Authorization') || ''), digest(expected)]);
  let difference = 0;
  const a = new Uint8Array(actualHash), b = new Uint8Array(expectedHash);
  for (let n = 0; n < a.length; n++) difference |= a[n] ^ b[n];
  if (!env.PILOT_TOKEN || difference) return new Response('Unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } });
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Read-only pilot', { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });

  const url = new URL(request.url);
  const match = /^\/img\/(i-[A-Za-z0-9]+)\/(s|m|l|xl|x2)\.(jpg|webp)$/.exec(url.pathname);
  if (url.pathname !== '/state' && (!match || match[1] !== PILOT_ID)) return json({ error: 'Outside one-image pilot' }, 404);
  const pointer = await env.PILOT_IMAGES.get(`registry/${PILOT_ID}.json`);
  if (!pointer) return json({ error: 'Pilot registry is not initialized' }, 503);
  let state;
  try { state = validateState(await pointer.json()); } catch { return json({ error: 'Invalid pilot registry' }, 503); }
  const active = currentGeneration(state);
  if (url.pathname === '/state') return json({ imageId: PILOT_ID, source: { checksum: state.source.checksum, serial: state.source.serial },
    ready: !!active, profile: PROFILE, display: Object.fromEntries(SLOTS.map(slot => [slot, displayPath(state, slot)])) });
  const [, , slot, format] = match;
  if (format === 'webp' && (!active || !['s', 'm'].includes(slot))) return json({ error: 'Current WebP not ready; select JPEG fallback' }, 404);

  let fromR2 = active && (format === 'webp' || !['s', 'm'].includes(slot));
  let response;
  let cacheStatus = 'BYPASS';
  if (fromR2) {
    const asset = active.assets[slot];
    // Resolve current state FIRST. Never look up a stable public URL in the byte cache.
    const key = new Request(`https://k4-image-pilot-cache.invalid/${asset.key}`);
    response = cache ? await cache.match(key) : null;
    if (response) cacheStatus = 'HIT';
    else {
      const object = await env.PILOT_IMAGES.get(asset.key);
      if (!object) {
        if (format === 'webp') return json({ error: 'Current WebP missing; select JPEG fallback' }, 404);
        fromR2 = false;
      } else {
        response = new Response(object.body, { headers: {
          'Content-Type': format === 'webp' ? 'image/webp' : 'image/jpeg',
          'Cache-Control': 'public, max-age=31536000, immutable',
          ETag: `"${asset.sha256}"`,
        } });
        if (cache) {
          const promise = cache.put(key, response.clone());
          if (context.waitUntil) context.waitUntil(promise); else await promise;
        }
        cacheStatus = 'MISS';
      }
    }
  }
  if (!fromR2) {
    cacheStatus = 'BYPASS';
    // Legacy JPEG remains JPEG, even when a WebP is ready. No transforms or redirects to WebP.
    // Follow trusted SmugMug redirects explicitly. No credentials are sent to image origins.
    let source = new URL(state.source.urls[slot]);
    for (let redirects = 0; redirects < 5; redirects++) {
      if (source.protocol !== 'https:' || !source.hostname.endsWith('.smugmug.com')) return json({ error: 'Unexpected image origin' }, 502);
      response = await (env.SOURCE_FETCH || fetch)(source.href, {
        headers: { Accept: 'image/jpeg', 'Cache-Control': 'no-cache' }, redirect: 'manual',
        cf: { cacheTtl: 0, cacheEverything: false }, signal: AbortSignal.timeout(25000),
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get('Location');
      if (!location) return json({ error: 'Invalid origin redirect' }, 502);
      await response.body?.cancel();
      source = new URL(location, source);
    }
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/jpeg')) return json({ error: 'JPEG source unavailable' }, 502);
  }
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', NO_CACHE);
  headers.delete('Age');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('X-K4-Pilot-Source', fromR2 ? 'r2' : 'smugmug-jpeg');
  headers.set('X-K4-Pilot-Revision', state.source.checksum);
  headers.set('X-K4-Pilot-Cache', cacheStatus);
  if (fromR2 && request.headers.get('If-None-Match') === headers.get('ETag')) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : response.body, { status: 200, headers });
}

export default {
  async fetch(request, env, context) {
    try { return await servePilot(request, env, context); }
    catch { return json({ error: 'Pilot temporarily unavailable' }, 503); }
  },
};
