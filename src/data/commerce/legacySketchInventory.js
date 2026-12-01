// Build-only inventory for the temporary static bridge. The archived live XML
// is immutable; this module never fetches the website or a Merchant endpoint.
import manifest from './legacySketchPaths.generated.json' with { type: 'json' };
import { galleryDataMap } from '../galleryMaps/MasterGalleryData.mjs';
import { getDirectChapterConfig } from '../chapterDirectConfigs.js';

let cached;
export function listLegacySketchLandingVariants() {
  if (cached) return cached;
  const seen = new Set();
  cached = manifest.paths.map(pathname => {
    const url = new URL(pathname, 'https://www.k4studios.com');
    const match = url.pathname.match(/^(.*)\/(i-[A-Za-z0-9]+)-sketch$/);
    if (url.origin !== 'https://www.k4studios.com' || !match || seen.has(url.pathname)) throw Error('Invalid or duplicate archived Sketch link');
    seen.add(url.pathname);
    const [, galleryPath, imageId] = match;
    const allImages = galleryDataMap[galleryPath];
    const image = allImages?.find(image => image.id === imageId);
    const config = getDirectChapterConfig(galleryPath);
    if (!image || !config) throw Error('Archived Sketch artwork cannot be rendered: ' + url.pathname);
    return { image, allImages, galleryPath, imageId, path: url.pathname, config };
  });
  return cached;
}

export function legacySketchArchiveHash() {
  return manifest.archiveSha256;
}
