export const LEGACY_IMAGE_PROFILE = 'webp-s60-m50-v1';
export const IMAGE_PROFILE = 'webp-s60-m50-l75-v2';
export const IMAGE_SLOTS = ['s', 'm', 'l', 'xl', 'x2'];
export function isImageProfile(profile) {
  return [LEGACY_IMAGE_PROFILE, IMAGE_PROFILE].includes(profile);
}
export function webpSlot(slot, profile) {
  return ['s', 'm'].includes(slot) || (slot === 'l' && profile === IMAGE_PROFILE);
}
function validFilename(filename, format) {
  if (typeof filename !== 'string' || filename.length > 512 || /[\\/?#\s]/.test(filename)) return false;
  try {
    if (/[\\/\u0000-\u001f\u007f]/.test(decodeURIComponent(filename))) return false;
  } catch {return false;}
  return (format === 'webp' ? /^.+\.webp$/i : /^.+\.jpe?g$/i).test(filename);
}
export function parseImageAssetKey(key) {
  const match = String(key || '').match(/^(webp|display)\/(i-[A-Za-z0-9]+)\/([a-f0-9]{32})\/(webp-s60-m50-v1|webp-s60-m50-l75-v2)\/(s|m|l|xl|x2)(?:\.(webp|jpg)|\/([^/]+))$/);
  if (!match) return null;
  const [,kind,id,checksum,profile,slot,legacyFormat,namedFilename] = match;
  const format = webpSlot(slot,profile) ? 'webp' : 'jpg';
  const filename = namedFilename || `${slot}.${legacyFormat}`;
  if (kind !== (format === 'webp' ? 'webp' : 'display') || !validFilename(filename,format)) return null;
  return {kind,id,checksum,profile,slot,format,filename,named:Boolean(namedFilename)};
}
export function imageAssetLocation(id, checksum, profile, slot, sourceUrl) {
  const source = new URL(sourceUrl);
  if (source.protocol !== 'https:' || !source.hostname.endsWith('.smugmug.com')
    || !source.pathname.includes(`/${id}/`) || /\/O\//i.test(source.pathname)) throw Error('Invalid display source');
  const originalName = source.pathname.split('/').at(-1);
  if (!validFilename(originalName,'jpg')) throw Error('Invalid display filename');
  const webp = webpSlot(slot,profile);
  const filename = webp ? originalName.replace(/\.jpe?g$/i,'.webp') : originalName;
  // A size folder prevents collisions when two mapped slots share the same
  // SmugMug source name but use different encoding settings.
  const key = `${webp ? 'webp' : 'display'}/${id}/${checksum}/${profile}/${slot}/${filename}`;
  if (!parseImageAssetKey(key)) throw Error('Invalid image asset location');
  return {key,filename};
}
// An L-only upgrade retains the already verified S/M and XL/X2 objects.
export function validImageAsset(asset, id, checksum, slot, activeProfile) {
  if (!asset || !isImageProfile(activeProfile) || !/^[a-f0-9]{64}$/.test(asset.sha256 || '')) return false;
  const webp = webpSlot(slot, activeProfile);
  const profiles = activeProfile === IMAGE_PROFILE && slot !== 'l'
    ? [IMAGE_PROFILE, LEGACY_IMAGE_PROFILE] : [activeProfile];
  const parsed = parseImageAssetKey(asset.key);
  return Boolean(parsed && parsed.id === id && parsed.checksum === checksum && parsed.slot === slot
    && profiles.includes(parsed.profile) && parsed.format === (webp ? 'webp' : 'jpg')
    && (!asset.filename || asset.filename === parsed.filename));
}
