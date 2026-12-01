import thumbnails from '../data/jumpbarThumbnails.generated.json';

// Only navigation renderers use this map. Artwork and preview URLs retain their
// normal size, format, R2 readiness, and freshness behavior.
export function getJumpbarThumbnail(source, href = '') {
  if (!source || typeof source !== 'string') return null;
  let pathname;
  try { pathname = new URL(source, 'https://www.k4studios.com').pathname; }
  catch { return null; }
  const imageId = pathname.match(/\/(i-[A-Za-z0-9]+)(?:\/|$)/)?.[1];
  const destination = String(href).split(/[?#]/)[0].replace(/\/all\/?$/, '').replace(/\/$/, '').toLowerCase();
  return thumbnails.images[thumbnails.destinations?.[destination] || imageId || pathname]?.url || null;
}
