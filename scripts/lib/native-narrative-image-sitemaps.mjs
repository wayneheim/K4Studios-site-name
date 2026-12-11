import {nativeNarrativeRoutes} from '../../src/utils/nativeNarrativeRoutes.mjs';

// Canonicalized, older supplemental sitemaps must not repeat a chapter already
// indexed in the dedicated Native American Narratives image sitemap.
export function removeGuestNativeNarrativeImageEntries(xml, filename) {
  if (!filename.startsWith('image-sitemap-')) return xml;
  return xml.replace(/<url>[\s\S]*?<\/url>/g, entry => {
    const loc = entry.match(/<loc>([^<]+)<\/loc>/)?.[1];
    if (!loc) return entry;
    const pathname = new URL(loc.replaceAll('&amp;', '&'), 'https://www.k4studios.com').pathname;
    const route = nativeNarrativeRoutes.find(route => pathname.startsWith(`${route.gallery}/i-`));
    const owner = route && `image-sitemap-wild-west-native-american-narratives-${route.tone.toLowerCase()}.xml`;
    return owner && filename !== owner ? '' : entry;
  });
}
