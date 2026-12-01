export const LEGACY_IMAGE_PROFILE = 'webp-s60-m50-v1';
export const IMAGE_PROFILE = 'webp-s60-m50-l75-v2';
export const IMAGE_SLOTS = ['s', 'm', 'l', 'xl', 'x2'];
export function isImageProfile(profile) {
  return [LEGACY_IMAGE_PROFILE, IMAGE_PROFILE].includes(profile);
}
export function webpSlot(slot, profile) {
  return ['s', 'm'].includes(slot) || (slot === 'l' && profile === IMAGE_PROFILE);
}
// An L-only upgrade retains the already verified S/M and XL/X2 objects.
export function validImageAsset(asset, id, checksum, slot, activeProfile) {
  if (!asset || !isImageProfile(activeProfile) || !/^[a-f0-9]{64}$/.test(asset.sha256 || '')) return false;
  const webp = webpSlot(slot, activeProfile);
  const profiles = activeProfile === IMAGE_PROFILE && slot !== 'l'
    ? [IMAGE_PROFILE, LEGACY_IMAGE_PROFILE] : [activeProfile];
  return profiles.some(profile => asset.key === `${webp ? 'webp' : 'display'}/${id}/${checksum}/${profile}/${slot}.${webp ? 'webp' : 'jpg'}`);
}
