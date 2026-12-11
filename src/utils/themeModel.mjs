export const normalizeThemeDataset = value => String(value || '').replace(/\\/g, '/').replace(/^\//, '');

export function getThemeScope(theme) {
  return theme?.scope || (theme?.additionalDatasets?.length ? 'shared' : 'gallery');
}

export function getThemeSourceDatasets(theme) {
  const sources = [theme?.dataset, ...(getThemeScope(theme) === 'shared' ? theme?.additionalDatasets || [] : [])];
  return [...new Set(sources.filter(Boolean).map(normalizeThemeDataset))];
}

export function getThemeShowOn(theme) {
  const defaults = {section: theme?.allOnly !== true, gallery: theme?.allOnly !== true, all: getThemeScope(theme) !== 'shared'};
  const showOn = {...defaults, ...theme?.showOn};
  if (theme?.allOnly === true) { showOn.section = false; showOn.gallery = false; }
  if (getThemeScope(theme) === 'shared') showOn.all = false;
  return showOn;
}

export function validateTheme(theme, registry = []) {
  if (!theme.name?.trim() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(theme.slug || '')) throw Error('A name and unique URL key are required.');
  if (!['gallery', 'shared'].includes(getThemeScope(theme))) throw Error('Choose single gallery or shared theme.');
  if (!theme.dataset || !normalizeThemeDataset(theme.dataset).startsWith('src/data/') || !theme.dataset.endsWith('.mjs')) throw Error('Choose a gallery source.');
  if (getThemeScope(theme) === 'gallery' && theme.additionalDatasets?.length) throw Error('Single-gallery themes can only use their own gallery.');
  if (getThemeScope(theme) === 'shared' && theme.showOn?.all === true) throw Error('/all browsers use single-gallery filters. Shared themes open their combined gallery view from widgets.');
  if (registry.some(other => other.slug === theme.slug && other !== theme)) throw Error('That URL key is already used. Display names may repeat; keys must be unique.');
  for (const source of getThemeSourceDatasets(theme)) {
    if (!source.startsWith('src/data/') || !source.endsWith('.mjs') || source.split('/').includes('..')
      || source.startsWith('src/data/Other/Photo-Shoots/')) throw Error('Choose a public gallery source.');
  }
  for (const [surface, visible] of Object.entries(theme.showOn || {})) {
    if (!['section', 'gallery', 'all'].includes(surface) || typeof visible !== 'boolean') throw Error('Invalid theme display setting.');
  }
}

export function getThemePickerItems(sources, slug) {
  const items = new Map();
  for (const {galleryData} of sources) for (const image of galleryData) {
    if (!image?.id || image.id === 'i-k4studios') continue;
    if (!items.has(image.id)) items.set(image.id, image);
    else if (slug && image.themes?.[slug] != null && items.get(image.id).themes?.[slug] == null) {
      const existing = items.get(image.id);
      items.set(image.id, {...existing, themes: {...existing.themes, [slug]: image.themes[slug]}});
    }
  }
  return [...items.values()];
}

export function createThemeSlug(name, dataset, scope, registry = []) {
  const slugify = value => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const location = normalizeThemeDataset(dataset).replace(/\.mjs$/, '').split('/').slice(-2).join('-');
  const base = slugify(`${name}-${scope === 'shared' ? 'shared' : location || 'gallery'}`);
  let slug = base, suffix = 2;
  while (registry.some(theme => theme.slug === slug)) slug = `${base}-${suffix++}`;
  return slug;
}

export function getThemeEditorLabel(theme) {
  const location = normalizeThemeDataset(theme.dataset).replace(/\.mjs$/, '').split('/').slice(-2).join(' / ');
  return `${theme.name} — ${getThemeScope(theme) === 'shared' ? 'Shared' : 'Gallery'}: ${location}`;
}

// Preserve every artwork field; a selected same-ID twin is one member across sources.
export function updateThemeMembership(sources, slug, orderedIds, previousSlug = slug) {
  const positions = new Map(orderedIds.map((id, index) => [id, index]));
  return sources.map(({dataset, galleryData}) => ({dataset, galleryData: galleryData.map(image => {
    if (!image || image.id === 'i-k4studios') return image;
    const membership = {...image.themes};
    delete membership[previousSlug];
    delete membership[slug];
    if (positions.has(image.id)) membership[slug] = positions.get(image.id);
    const result = {...image};
    if (Object.keys(membership).length) result.themes = membership;
    else delete result.themes;
    return result;
  })}));
}
