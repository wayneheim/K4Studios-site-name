export const GALLERY_URL_FIELDS = Object.freeze([
  ['src', 'Src'], ['srcXL', 'Src XL'], ['srcL', 'Src L'],
  ['srcM', 'Src M'], ['srcS', 'Src S'], ['srcX2', 'Src X2'],
  ['srcOriginal', 'Src Original'],
]);
const blank = value => value == null || (typeof value === 'string' && value.trim() === '');

export function missingGalleryUrlFields(record) {
  return GALLERY_URL_FIELDS.map(([field]) => field).filter(field => blank(record?.[field]));
}

export function fillMissingGalleryUrls(record, values) {
  const next = { ...record };
  const filled = [];
  for (const field of missingGalleryUrlFields(record)) {
    if (typeof values?.[field] !== 'string' || !values[field].trim()) continue;
    next[field] = values[field];
    filled.push(field);
  }
  return { record: next, filled };
}
