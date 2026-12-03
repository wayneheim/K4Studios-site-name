// Source URLs are optional: an older record must not clear a newer URL merely
// because its editor did not load that field. Clearing a URL is explicit.
const FIELDS = [
  'title', 'alt', 'description', 'story', 'notes', 'keywords', 'rating',
  'contentSource', 'src', 'srcXL', 'srcL', 'srcM', 'srcS', 'srcX2', 'srcOriginal',
  'visibility', 'noSketch', 'status',
];
function value(item, field) {
  if (field === 'notes') return item?.collectorNotes ?? item?.notes ?? '';
  if (field === 'keywords') {
    const keywords = item?.tags ?? item?.keywords ?? [];
    return Array.isArray(keywords) ? keywords : String(keywords).split(',').map(s => s.trim()).filter(Boolean);
  }
  if (field === 'noSketch') return item?.noSketch === true ? true : null;
  if (field === 'status') return item?.status && item.status !== 'active' ? item.status : null;
  return item?.[field];
}

export function buildGalleryEditPatch(current, baseline, changedFields = []) {
  const dirty = new Set([...changedFields].map(field =>
    field === 'collectorNotes' ? 'notes' : field === 'tags' ? 'keywords' : field));
  const patch = {};
  for (const field of FIELDS) {
    const next = value(current, field);
    const previous = value(baseline, field);
    if (next === undefined) continue;
    if (dirty.size && !dirty.has(field) && field !== 'contentSource') continue;
    if ((!dirty.size || !dirty.has(field)) && JSON.stringify(next) === JSON.stringify(previous)) continue;
    patch[field] = next;
  }
  return patch;
}

export function applyGalleryEditPatch(baseline, patch) {
  const next = { ...baseline, ...patch };
  if (Object.hasOwn(patch, 'notes')) next.collectorNotes = patch.notes;
  if (Object.hasOwn(patch, 'keywords')) next.tags = patch.keywords;
  return next;
}
