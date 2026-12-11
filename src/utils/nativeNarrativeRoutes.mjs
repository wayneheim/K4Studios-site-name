const wildWest = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West';
export const nativeNarrativeRoutes = Object.freeze([
  { slug: 'na-narrative-color-images', tone: 'Color', portrait: 'NA-Color', gallery: `${wildWest}/Native-Americans/NA-Narratives-Color` },
  { slug: 'na-narrative-b-w-images', tone: 'Black-White', portrait: 'NA-Black-White', gallery: `${wildWest}/Native-Americans/NA-Narratives-Black-White` },
]);

// A real narrative gallery owns these chapters; other appearances are guests.
// Unrelated artwork keeps its existing canonical-selection policy.
export function preferredNativeNarrativePath(paths) {
  return paths.find(path => nativeNarrativeRoutes.some(route =>
    path === route.gallery || path.startsWith(`${route.gallery}/`)));
}

// Keep the Western /all theme working as a curated guest selection. Retired
// entrance links and Portrait theme aliases lead to the new physical collection.
export function legacyNativeNarrativeTarget(value) {
  const url = new URL(value, 'https://www.k4studios.com');
  const path = url.pathname.replace(/\/$/, '');
  for (const route of nativeNarrativeRoutes) {
    if (url.searchParams.get('theme') !== route.slug) continue;
    const western = `${wildWest}/Western-Narratives/${route.tone}`;
    const portrait = `${wildWest}/Native-Americans/${route.portrait}`;
    if ([western, portrait, `${portrait}/all`].includes(path)) return `${route.gallery}/all`;
  }
  // Saved, physical Portrait theme aliases have no query string.
  const savedRoute = nativeNarrativeRoutes.find(route => path ===
    `${wildWest}/Native-Americans/${route.portrait}/all/themes/${route.slug}`);
  return savedRoute ? `${savedRoute.gallery}/all` : null;
}
