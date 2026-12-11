export const BROWSE_GALLERY = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color';
const KEY = 'k4:collection-browse:v1';
const isGalleryPath = value => typeof value === 'string'
  && /^\/(?:Galleries|Other)\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/i.test(value);
const isCollectionReturn = (galleryPath, returnPath) => returnPath === `${galleryPath}/all`
  || galleryPath === BROWSE_GALLERY && returnPath === `${galleryPath}/all-test`;

export function saveBrowseContext(storage, snapshot, token) {
  if (!isGalleryPath(snapshot.galleryPath) || !isCollectionReturn(snapshot.galleryPath, snapshot.returnPath)) return null;
  try {
    const saved = JSON.parse(storage.getItem(KEY) || '{}');
    const entries = Object.entries(saved).slice(-19);
    storage.setItem(KEY, JSON.stringify(Object.fromEntries([...entries, [token, {...snapshot, token}]])));
    return token;
  } catch { return null; }
}

export function readBrowseContext(storage, url, galleryPath, imageId) {
  if (!isGalleryPath(galleryPath)) return null;
  try {
    const token = new URL(url, 'https://www.k4studios.com').searchParams.get('browse');
    const context = JSON.parse(storage.getItem(KEY) || '{}')[token];
    if (!context || context.galleryPath !== galleryPath
      || !isCollectionReturn(galleryPath, context.returnPath)
      || !Array.isArray(context.ids) || !context.ids.length || context.ids.length > 3000
      || context.ids.some(id => !/^i-[a-z0-9]+$/i.test(id))
      || new Set(context.ids).size !== context.ids.length
      || (imageId && !context.ids.includes(imageId))) return null;
    return context;
  } catch { return null; }
}

export function selectBrowseImages(context, images, placeholders = false) {
  if (!context) return images;
  const byId = new Map(images.map(image => [image.id, image]));
  return context.ids.map(id => byId.get(id) || (placeholders ? {id, __placeholder: true} : null)).filter(Boolean);
}

export function withBrowseContext(path, context) {
  if (!path || !context) return path;
  const url = new URL(path, 'https://www.k4studios.com');
  url.searchParams.set('browse', context.token);
  return url.pathname + url.search + url.hash;
}
