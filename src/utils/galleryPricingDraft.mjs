import { artistProofState, validateArtistProof, validateEditionCounts } from '../data/editionPolicy.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function acknowledgePricingDraft(current = {}, saved = {}) {
  return Object.fromEntries(Object.entries(current).filter(([key, value]) => !same(value, saved[key])));
}

export function reconcilePricingDrafts(drafts = {}, records, registry) {
  const result = {};
  for (const record of records) {
    const draft = drafts[record.id];
    if (!draft) continue;
    const series = registry?.series?.[record._seriesId];
    if (!registry) { result[record.id] = draft; continue; }
    const next = { ...draft };
    if (Object.hasOwn(next, 'yearCreated') && same(next.yearCreated, series?.yearCreated || '')) delete next.yearCreated;
    if (Object.hasOwn(next, 'excludeSizes') && same(next.excludeSizes, series?.excludeSizes || {})) delete next.excludeSizes;
    for (const field of ['soldBySize', 'printedBySize']) {
      if (!next[field]) continue;
      const pending = {};
      for (const [tier, sizes] of Object.entries(next[field])) {
        const changed = Object.fromEntries(Object.entries(sizes).filter(([size, value]) => value !== (series?.editionData?.[tier]?.[field]?.[size] || 0)));
        if (Object.keys(changed).length) pending[tier] = changed;
      }
      if (Object.keys(pending).length) next[field] = pending;
      else delete next[field];
    }
    if (next.proofs) {
      const pending = Object.fromEntries(Object.entries(next.proofs).filter(([, proof]) =>
        !same(artistProofState(proof.value), artistProofState(series?.editionData?.[proof.seriesKey]?.artistProofsBySize?.[proof.size]))));
      if (Object.keys(pending).length) next.proofs = pending;
      else delete next.proofs;
    }
    if (Object.keys(next).length) result[record.id] = next;
  }
  return result;
}

// Absolute values make retrying a partially completed save safe. Validate the
// full draft first and keep it queued if any requested write fails.
export function buildGalleryPricingRequests({ image, galleryPath, draft, tiers }) {
  for (const field of ['soldBySize', 'printedBySize']) {
    for (const [tier, counts] of Object.entries(draft[field] || {})) validateEditionCounts(tier, counts);
  }
  for (const proof of Object.values(draft.proofs || {})) validateArtistProof(proof.value);
  const requests = [];
  const register = Object.keys(draft).some(field => field !== 'proofs');
  if (register) requests.push({
    action: 'register', imageId: image.id, galleryPath, tiers,
    ...(Object.hasOwn(draft, 'yearCreated') ? { yearCreated: draft.yearCreated } : {}),
    ...(Object.hasOwn(draft, 'excludeSizes') ? { excludeSizes: draft.excludeSizes } : {}),
    title: image.title || '', src: image.srcXL || image.src || '',
  });
  const countTiers = new Set([...Object.keys(draft.soldBySize || {}), ...Object.keys(draft.printedBySize || {})]);
  for (const tier of countTiers) requests.push({ action: 'setEditionData', imageId: image.id, data: {
    tier, soldBySize: draft.soldBySize?.[tier] || {}, printedBySize: draft.printedBySize?.[tier] || {},
  } });
  for (const proof of Object.values(draft.proofs || {})) requests.push({ action: 'setArtistProof', imageId: image.id, data: {
    tier: proof.seriesKey, size: proof.size, proof: validateArtistProof(proof.value),
  } });
  return requests;
}

export async function saveGalleryPricingDraft({ fetcher = fetch, ...options }) {
  const requests = buildGalleryPricingRequests(options);
  for (const body of requests) {
    const response = await fetcher('/.netlify/functions/seriesRegistry', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(await response.text());
  }
  return { registered: requests.some(request => request.action === 'register') };
}
