import {IMAGE_SLOTS, validImageAsset} from './profiles.js';

// Management/build use only. Image GETs and ordinary chapter ready checks do
// not gain five recurring storage operations from this repair check.
export async function inspectPhysicalAssets(bucket, pointer) {
  const present = {}, missing = [];
  for (const slot of IMAGE_SLOTS) {
    const asset = pointer?.active?.assets?.[slot];
    if (!validImageAsset(asset, pointer?.imageId, pointer?.active?.checksum, slot, pointer?.active?.profile)) {
      missing.push(slot); continue;
    }
    const object = await (bucket.head ? bucket.head(asset.key) : bucket.get(asset.key));
    const type = object?.httpMetadata?.contentType;
    const valid = object && (object.size === undefined || object.size === asset.bytes) &&
      (!type || type === (asset.contentType || (asset.key.endsWith('.webp') ? 'image/webp' : 'image/jpeg')));
    await object?.body?.cancel();
    if (valid) present[slot] = asset;
    else missing.push(slot);
  }
  return {present, missing, complete: missing.length === 0};
}
