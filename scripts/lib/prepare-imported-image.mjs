import crypto from 'node:crypto';
import {currentImageReady} from '../../cloudflare-worker/src/images/acquisition.js';
import {IMAGE_SLOTS} from '../../cloudflare-worker/src/images/profiles.js';
import {NATIVE_DISPLAY_SLOTS, publicDisplayKey} from '../../cloudflare-worker/src/images/public-display.js';

// Exact-key reads only, restricted to genuinely new imported ImageKeys. There
// is no bucket listing, whole-registry download, or fallback to speculative JPG.
export function importedImagePreparer({root, client, heal, native = true}) {
  const suffix = (bucket, key) => `r2/buckets/${bucket}/objects/` + key.split('/').map(encodeURIComponent).join('/');
  const pointerFor = async id => {
    const response = await client.request(suffix('k4-images', 'registry/' + id + '.json'));
    return response.status === 404 ? null : response.json();
  };
  async function verify(pointer) {
    if (!currentImageReady(pointer)) return false;
    for (const size of IMAGE_SLOTS) {
      const asset = pointer.active.assets[size];
      const keys = [['k4-images', asset.key]];
      if (native && NATIVE_DISPLAY_SLOTS.includes(size)) keys.push(['k4-public-display', publicDisplayKey(pointer.imageId, size)]);
      for (const [bucket, key] of keys) {
        const response = await client.request(suffix(bucket, key));
        if (response.status === 404) return false;
        const bytes = Buffer.from(await response.arrayBuffer());
        const type = key.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
        if (response.headers.get('Content-Type')?.split(';')[0] !== type || bytes.length !== asset.bytes
          || crypto.createHash('sha256').update(bytes).digest('hex') !== asset.sha256) return false;
      }
    }
    return true;
  }
  return async image => {
    if (!image.galleries?.length || image.galleries.some(gallery => /^\/?Other\/Expeditions(?:\/|$)/i.test(gallery)))
      throw Error('Expedition images cannot enter R2 preparation');
    let pointer = await pointerFor(image.id);
    if (pointer && pointer.imageId !== image.id) throw Error('Image registry identity mismatch');
    if (!await verify(pointer)) {
      const prepare = heal || (await import('./local-image-healer.mjs')).healLocalImage;
      await prepare({root, client, item: image});
      pointer = await pointerFor(image.id);
      if (pointer?.imageId !== image.id || !await verify(pointer)) throw Error('New imported image is not fully published and verified: ' + image.id);
    }
    return {verified: true, readiness: {checksum: pointer.active.checksum,
      variants: Object.fromEntries(Object.entries(pointer.active.assets).map(([size, asset]) => [size, {
        width: asset.width, height: asset.height, format: asset.key.endsWith('.webp') ? 'webp' : 'jpeg',
        ...(asset.quality ? {quality: asset.quality} : {}),
      }]))}};
  };
}
