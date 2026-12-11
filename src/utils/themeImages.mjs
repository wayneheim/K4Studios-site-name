import { getThemeGalleryPath } from './themeLinks.mjs';
import { getThemeSourceDatasets, normalizeThemeDataset } from './themeModel.mjs';

export function getThemeDatasets(theme) {
  return getThemeSourceDatasets(theme);
}

export function mergeThemeImages(theme, sources) {
  const images = new Map();
  const allowedSources = new Set(getThemeDatasets(theme));
  for (const { dataset, galleryData } of sources) {
    if (!allowedSources.has(normalizeThemeDataset(dataset))) continue;
    for (const image of galleryData || []) {
      const visibility = String(image?.visibility ?? '').trim().toLowerCase();
      if (!image?.id || image.id === 'i-k4studios'
        || !['show', 'normal'].includes(visibility) || image.show === false || image.hidden === true
        || typeof image.themes?.[theme.slug] === 'undefined') continue;
      const key = image.id.toLowerCase();
      if (!images.has(key)) images.set(key, {
        ...image, themeGalleryPath: getThemeGalleryPath({ dataset }),
      });
    }
  }
  return [...images.values()].sort((a, b) => a.themes[theme.slug] - b.themes[theme.slug]);
}
