export function getThemeGalleryPath(theme) {
  return String(theme?.dataset || '')
    .replace(/\\/g, '/')
    .replace(/^src\/data\//i, '/')
    .replace(/\.mjs$/i, '');
}

export function themeMatchesGallery(theme, galleryKey) {
  if (theme?.visible === false || !theme?.dataset || !galleryKey) return false;
  const normalize = value => String(value).toLowerCase().replace(/\\/g, '/')
    .replace(/^src\/data\//, '').replace(/^\//, '').replace(/^galleries\//, '')
    .replace(/\.mjs$/, '').replace(/\/$/, '');
  const key = normalize(galleryKey);
  if (!key) return false;
  return [theme.dataset, ...(theme.galleryKeys || [])].some(source => {
    const candidate = normalize(source);
    return candidate && (candidate.includes(key) || key.includes(candidate));
  });
}
