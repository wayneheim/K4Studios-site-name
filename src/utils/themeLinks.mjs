import { getThemeScope, getThemeSourceDatasets, getThemeShowOn } from './themeModel.mjs';
import { siteNav } from '../data/siteNav.js';
import { nativeNarrativeRoutes } from './nativeNarrativeRoutes.mjs';

// Water's source module is nested one level below its public gallery entrance.
// Use the same public path for widgets, /all matching, and artwork links.
const publicGalleryPaths = new Map([
  ['Galleries/Painterly-Fine-Art-Photography/Landscapes/By-Theme/Water/Water',
    '/Galleries/Painterly-Fine-Art-Photography/Landscapes/By-Theme/Water'],
]);

const normalize = value => String(value).toLowerCase().replace(/\\/g, '/')
  .replace(/^src\/data\//, '').replace(/^\//, '').replace(/^galleries\//, '')
  .replace(/\.mjs$/, '').replace(/\/$/, '');
const sectionGalleries = new Map();
function indexSections(nodes) {
  return nodes.flatMap(node => {
    const descendants = indexSections(node.children || []);
    if (node.href && descendants.length) sectionGalleries.set(normalize(node.href), new Set(descendants));
    return [...(node.href ? [normalize(node.href)] : []), ...descendants];
  });
}
indexSections(siteNav);

export function getThemeGalleryPath(theme) {
  const galleryPath = String(theme?.dataset || '')
    .replace(/\\/g, '/')
    .replace(/^src\/data\//i, '/')
    .replace(/\.mjs$/i, '');
  return publicGalleryPaths.get(galleryPath.replace(/^\//, '')) || galleryPath;
}

// Use the theme's source, never its name or the zone displaying the widget.
// Unsplit galleries use the warm color palette too.
export function getThemeGalleryTone(theme) {
  return /(?:^|[/-])Black-White\/?$/i.test(getThemeGalleryPath(theme)) ? 'black-white' : 'color';
}

export function themeMatchesGallery(theme, galleryKey, { surface = 'widget', includeAll = false } = {}) {
  if (theme?.visible === false || !theme?.dataset || !galleryKey) return false;
  const key = normalize(galleryKey);
  if (!key) return false;
  const sources = getThemeSourceDatasets(theme).map(dataset => getThemeGalleryPath({dataset}));
  const resolvedSurface = surface === 'widget'
    ? sources.some(source => normalize(source) === key) ? 'gallery' : 'section'
    : surface;
  const showOn = getThemeShowOn(theme);
  if (showOn[resolvedSurface] === false
    && !(includeAll && resolvedSurface === 'section' && showOn.all)) return false;
  // Additional datasets are explicit gallery assignments, just like the
  // primary dataset. Widgets and /all filters must honor the same registry.
  const assignments = getThemeScope(theme) === 'gallery' && resolvedSurface !== 'section'
    ? sources : [...sources, ...(theme.galleryKeys || [])];
  // /Galleries is the parent of both gallery trees, rather than a siteNav node.
  if (resolvedSurface === 'section' && key === 'galleries') {
    return sources.some(source => source.startsWith('/Galleries/'));
  }
  return assignments.some(source => {
    const candidate = normalize(source);
    if (resolvedSurface !== 'section') return candidate === key;
    return candidate && (candidate === key || candidate.startsWith(`${key}/`)
      || sectionGalleries.get(key)?.has(candidate));
  });
}

export function getThemeWidgetThemes(registry, galleryKey, { galleryPaths = [], includeGalleryThemes = false } = {}) {
  // Zone widgets include their descendants' /all filters as well as themes
  // explicitly shown on the zone. Individual gallery entrance rules stay local.
  const matches = registry.filter(theme => themeMatchesGallery(theme, galleryKey, { includeAll: true })
    || (includeGalleryThemes && themeMatchesGallery(theme, galleryKey, {surface: 'all'}))
    || galleryPaths.some(path => themeMatchesGallery(theme, path, { surface: 'all' })
      || themeMatchesGallery(theme, path, { surface: 'section' })));
  // Stable partition: section landings introduce their multi-gallery themes first.
  // Collection /all bars keep registry order and use a separate call path.
  if (registry.some(theme => getThemeSourceDatasets(theme).some(source => normalize(getThemeGalleryPath({dataset:source})) === normalize(galleryKey)))) return matches;
  return [...matches.filter(theme => getThemeScope(theme) === 'shared'),
    ...matches.filter(theme => getThemeScope(theme) !== 'shared')];
}

export function getThemeWidgetUrl(theme, { galleryKey = '', galleryPaths = [], useAllBrowser = false } = {}) {
  const datasetPath = getThemeGalleryPath(theme);
  const collectionPath = getThemeScope(theme) === 'gallery'
    ? galleryPaths.find(path => themeMatchesGallery(theme, path, { surface: 'all' }))
    : null;
  const isZone = galleryKey && !getThemeSourceDatasets(theme).some(source => normalize(getThemeGalleryPath({dataset:source})) === normalize(galleryKey));
  const useAll = (getThemeScope(theme) === 'gallery' && (useAllBrowser || theme.linkToAll === true || collectionPath || isZone))
    || nativeNarrativeRoutes.some(route => route.slug === theme.slug);
  return `${collectionPath || datasetPath}${useAll ? '/all' : ''}?theme=${theme.slug}&view=grid`;
}
