import { themeMatchesGallery } from './themeLinks.mjs';

export function isWaynePicksTheme(theme) {
  const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalize(theme?.name) === 'waynespicks' || normalize(theme?.slug) === 'waynespicks';
}

export function getWaynePicks({ themes, images, galleryPath }) {
  const theme = themes.find(candidate => isWaynePicksTheme(candidate)
    && themeMatchesGallery(candidate, galleryPath, { surface: 'all' }));
  const selected = theme
    ? images.filter(image => image.themes?.[theme.slug] != null)
      .sort((a, b) => a.themes[theme.slug] - b.themes[theme.slug])
    : images.filter(image => image.rating === 5);
  return { themeSlug: theme?.slug || null, source: theme ? 'theme' : 'rating', imageIds: selected.map(image => image.id) };
}
