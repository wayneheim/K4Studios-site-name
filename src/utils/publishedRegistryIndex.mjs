// Explicit snapshots for published artwork rendering. Live admin readers keep
// their existing uncached functions; construct a new index for a new registry.
export function createSeriesIdLookup(registry) {
  const images = { ...(registry?.images || {}) }, fallback = new Map();
  for (const [key, value] of Object.entries(images)) {
    const colon = key.indexOf(':');
    if (colon >= 0 && !fallback.has(key.slice(0, colon))) fallback.set(key.slice(0, colon), value);
  }
  return (imageId, galleryPath = '') => {
    if (!imageId || !registry?.images) return null;
    const clean = String(galleryPath || '').replace(/^\/+/, '').replace(/\/+$/, '');
    const dataset = clean ? `/src/data/${clean}.mjs` : '';
    for (const key of [`${imageId}:${dataset}`, `${imageId}:${galleryPath}`, imageId]) if (images[key]) return images[key];
    return fallback.has(imageId) ? fallback.get(imageId) : null;
  };
}

export function createOimLookup(registry) {
  const images = { ...(registry?.images || {}) }, marked = new Set();
  for (const [key, value] of Object.entries(images)) if (value?.classification === 'oim') marked.add(key.split(':')[0]);
  return (imageId, galleryPath) => {
    const id = String(imageId || '').replace(/-sketch$/i, '');
    if (!id) return false;
    const path = String(galleryPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const dataset = path.startsWith('src/data/') ? `/${path}` : `/src/data/${path}.mjs`;
    const key = `${id}:${dataset}`;
    if (Object.hasOwn(images, key)) return images[key]?.classification === 'oim';
    return marked.has(id);
  };
}
