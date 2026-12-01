import { createImageJob, pendingImageJobKey, imageJobKey } from './job-store.js';
import { IMAGE_PROFILE, IMAGE_SLOTS, validImageAsset } from './profiles.js';
export const normalizeGallery = (value) => String(value || '').replace(/^\/+|\/+$/g, '');
export const isNamedGallery = (value) => {
  const gallery = normalizeGallery(value);
  return gallery.startsWith('Galleries/') || gallery === 'Other/K4-Select-Series/Engrained/Engrained-Series';
};
const json = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
});
const read = async (store, key) => (await store.get(key))?.json();
export async function acquisitionJobId(imageId) {
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('acquire-v1:' + imageId)))].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${hash.slice(0,8)}-${hash.slice(8,12)}-${hash.slice(12,16)}-${hash.slice(16,20)}-${hash.slice(20,32)}`;
}
export function currentImageReady(pointer) {
  return !!(pointer?.source?.checksum && pointer.active?.checksum === pointer.source.checksum &&
    pointer.active?.serial === pointer.source.serial && pointer.active?.profile === IMAGE_PROFILE &&
    IMAGE_SLOTS.every(slot => validImageAsset(pointer.active.assets?.[slot], pointer.imageId, pointer.source.checksum, slot, IMAGE_PROFILE)));
}

// Only the visible chapter component posts here. Image GETs, preloaders, grids,
// and the warmer never call this endpoint, even on a cold byte cache.
export async function handleImageView(request, env) {
  if (env.IMAGE_ACQUISITION_ENABLED !== 'true' || !env.IMAGE_REGISTRY) return json({ error: 'Not found' }, 404);
  const origin = request.headers.get('Origin');
  const allowed = String(env.IMAGE_VIEW_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!origin || !allowed.includes(origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
      !request.headers.get('Content-Type')?.startsWith('application/json')) return json({ error: 'Forbidden' }, 403);
  const purpose = [request.headers.get('Purpose'), request.headers.get('Sec-Purpose'), request.headers.get('X-K4-Warmer')].join(' ');
  const ua = request.headers.get('User-Agent') || '';
  if (/prefetch|prerender|warm|true/i.test(purpose) || /bot|crawler|spider|k4-cache-warmer|lighthouse/i.test(ua) || request.cf?.botManagement?.verifiedBot)
    return json({ state: 'ignored' });
  try {
    const raw = await request.text();
    if (raw.length > 2048) return json({ error: 'Too large' }, 413);
    const body = JSON.parse(raw), gallery = normalizeGallery(body.gallery);
    if (!/^i-[A-Za-z0-9]+$/.test(body.imageId || '') || !isNamedGallery(gallery) ||
        body.surface !== 'chapter' || body.size !== 'l' || body.visible !== true || body.loaded !== true)
      return json({ state: 'ignored' });
    const store = env.IMAGE_REGISTRY;
    const catalog = await read(store, 'manager/eligible.json');
    const memberships = catalog?.images?.[body.imageId];
    if (!Array.isArray(memberships) || !memberships.some(index => catalog.galleries?.[index] === gallery))
      return json({ state: 'ineligible' });
    if (currentImageReady(await read(store, `registry/${body.imageId}.json`))) return json({ state: 'ready' });
    const id = await acquisitionJobId(body.imageId);
    const pending = await store.get(pendingImageJobKey(id));
    const existing = pending || await store.get(imageJobKey(id)), previous = existing ? await existing.json() : null;
    if (previous && (['queued', 'running'].includes(previous.state) || Date.now() - Date.parse(previous.updatedAt || previous.createdAt) < 86400000))
      return json({ state: previous.state, queued: false });
    const job = { id, kind: 'acquire', imageId: body.imageId, gallery, label: body.imageId,
      state: 'queued', createdAt: new Date().toISOString(), freeOnly: true, source: 'visible-chapter' };
    const saved = await createImageJob(store, job, pending ? { etagMatches: pending.etag } : { etagDoesNotMatch: '*' });
    return json({ state: 'queued', queued: !!saved }, 202);
  } catch { return json({ error: 'Acquisition is temporarily unavailable' }, 503); }
}
