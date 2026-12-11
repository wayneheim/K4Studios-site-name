import { getThemeScope, getThemeSourceDatasets, getThemeShowOn } from './themeModel.mjs';
import { siteNav } from '../data/siteNav.js';
import { nativeNarrativeRoutes } from './nativeNarrativeRoutes.mjs';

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
  return String(theme?.dataset || '')
    .replace(/\\/g, '/')
    .replace(/^src\/data\//i, '/')
    .replace(/\.mjs$/i, '');
}

export function themeMatchesGallery(theme, galleryKey, { surface = 'widget', includeAll = false } = {}) {
  if (theme?.visible === false || !theme?.dataset || !galleryKey) return false;
  const key = normalize(galleryKey);
  if (!key) return false;
  const sources = getThemeSourceDatasets(theme);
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
  return assignments.some(source => {
    const candidate = normalize(source);
    if (resolvedSurface !== 'section') return candidate === key;
    return candidate && (candidate === key || candidate.startsWith(`${key}/`)
      || sectionGalleries.get(key)?.has(candidate));
  });
}

export function getThemeWidgetThemes(registry, galleryKey, { galleryPaths = [] } = {}) {
  // Zone widgets include their descendants' /all filters as well as themes
  // explicitly shown on the zone. Individual gallery entrance rules stay local.
  const matches = registry.filter(theme => themeMatchesGallery(theme, galleryKey, { includeAll: true })
    || galleryPaths.some(path => themeMatchesGallery(theme, path, { surface: 'all' })
      || themeMatchesGallery(theme, path, { surface: 'section' })));
  // Stable partition: section landings introduce their multi-gallery themes first.
  // Collection /all bars keep registry order and use a separate call path.
  if (registry.some(theme => getThemeSourceDatasets(theme).some(source => normalize(source) === normalize(galleryKey)))) return matches;
  return [...matches.filter(theme => getThemeScope(theme) === 'shared'),
    ...matches.filter(theme => getThemeScope(theme) !== 'shared')];
}

export function getThemeWidgetUrl(theme, { galleryKey = '', galleryPaths = [] } = {}) {
  const datasetPath = getThemeGalleryPath(theme);
  const collectionPath = getThemeScope(theme) === 'gallery'
    ? galleryPaths.find(path => themeMatchesGallery(theme, path, { surface: 'all' }))
    : null;
  const isZone = galleryKey && !getThemeSourceDatasets(theme).some(source => normalize(source) === normalize(galleryKey));
  const useAll = (getThemeScope(theme) === 'gallery' && (collectionPath || isZone))
    || nativeNarrativeRoutes.some(route => route.slug === theme.slug);
  return `${collectionPath || datasetPath}${useAll ? '/all' : ''}?theme=${theme.slug}&view=grid`;
}
