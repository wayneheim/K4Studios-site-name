const galleryPath = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color';
const aliases = {
  'cowboys-and-horses': 'cowboys-and-horses-narrative',
  'frontier-women': 'frontier-women-narrative',
  'the-chase': '',
};

// Keep saved Narrative links local; Portrait themes retain their own identities.
export function resolveNarrativeColorThemeSlug(slug, path) {
  if (String(path || '').replace(/\/$/, '').toLowerCase() !== galleryPath.toLowerCase()) return slug;
  return Object.hasOwn(aliases, slug) ? aliases[slug] : slug;
}
