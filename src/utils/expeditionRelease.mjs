// Graduation is explicit and local to one master scrape. The destination is
// the Expedition's collection landing page, never an individual artwork URL.
export function createExpeditionReleaseIndex(graduated, href) {
  const index = new Map();
  if (!graduated || typeof graduated !== 'object' || Array.isArray(graduated)) throw new Error('Invalid graduation list.');
  if (typeof href!=='string' || !href.startsWith('/Galleries/') || /[\\?#\s]/.test(href)
    || new URL(href,'https://www.k4studios.com').pathname!==href) throw new Error('Invalid graduation gallery link.');
  for (const [imageId,date] of Object.entries(graduated)) {
    const timestamp=typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date+'T12:00:00Z') : null;
    if (!/^i-[A-Za-z0-9]+$/.test(imageId) || imageId.toLowerCase()==='i-k4studios'
      || !timestamp || Number.isNaN(timestamp.valueOf()) || timestamp.toISOString().slice(0,10)!==date)
      throw new Error('Invalid graduation entry.');
    index.set(imageId.toLowerCase(), {imageId,date,href});
  }
  return index;
}

export function releasedImage(index, imageId) {
  const id = String(imageId || '').replace(/^i-/i, '');
  return index?.get(`i-${id}`.toLowerCase()) || null;
}
