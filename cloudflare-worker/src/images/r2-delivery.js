// Read-only delivery. Requests never enroll images, fetch masters, or start conversions.
import { isImageProfile, webpSlot, validImageAsset } from './profiles.js';
import { isNamedGallery } from './acquisition.js';
const unavailable = () =>
  new Response("Current WebP unavailable", {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
export async function resolveR2Delivery(
  request,
  route,
  env,
  ctx,
  cache = globalThis.caches?.default,
) {
  if (env.IMAGE_R2_ENABLED !== "true" || !env.IMAGE_REGISTRY) return null;
  const id = route.canonicalImageId,
    slot = route.size === "src" ? "xl" : route.size,
    format = route.format || "jpg";
  if (
    !/^i-[A-Za-z0-9]+$/.test(id) ||
    !["s", "m", "l", "xl", "x2"].includes(slot)
  )
    return null;
  try {
    const pointer = await env.IMAGE_REGISTRY.get("registry/" + id + ".json");
    if (!pointer) return format === "webp" ? { response: unavailable() } : null;
    const state = await pointer.json();
    if (
      state.imageId !== id ||
      !/^[a-f0-9]{32}$/.test(state.source?.checksum || "") ||
      !state.galleries?.some(isNamedGallery)
    )
      return format === "webp" ? { response: unavailable() } : null;
    const checksum = state.source.checksum;
    const revision = Number.isInteger(state.source.serial)
      ? `${checksum}-r${state.source.serial}`
      : checksum;
    const source = state.source.urls?.[slot];
    let sourceUrls = [];
    if (source) {
      const url = new URL(source);
      if (
        url.protocol === "https:" &&
        url.hostname.endsWith(".smugmug.com") &&
        url.pathname.includes("/" + id + "/") &&
        !/\/O\//.test(url.pathname)
      )
        sourceUrls = [url.href];
    }
    const ready =
      state.active?.checksum === checksum &&
      isImageProfile(state.active?.profile) &&
      (state.active.serial === undefined ||
        state.active.serial === state.source.serial);
    const asset = ready ? state.active.assets?.[slot] : null;
    const webp = webpSlot(slot, state.active?.profile);
    if (format === "webp" && (!webp || !asset))
      return { revision, sourceUrls, response: unavailable() };
    if (!asset || (format === "jpg" && webp))
      return { revision, sourceUrls, response: null };
    if (!validImageAsset(asset, id, checksum, slot, state.active?.profile))
      return format === "webp"
        ? { response: unavailable() }
        : { revision, sourceUrls, response: null };
    const key = new Request(
      "https://k4-r2-cache.invalid/" + asset.key + "?sha256=" + asset.sha256,
    );
    const validatedAt=Date.now();
    let response = cache ? await cache.match(key) : null;
    if(response&&(response.headers.get('ETag')!=='"'+asset.sha256+'"'||response.headers.get('Content-Type')!==(webp?'image/webp':'image/jpeg'))){await response.body?.cancel();response=null;}
    let cacheStatus = "HIT";
    if (!response) {
      const object = await env.IMAGE_REGISTRY.get(asset.key);
      if (!object)
        return format === "webp"
          ? { revision, sourceUrls, response: unavailable() }
          : { revision, sourceUrls, response: null };
      response = new Response(object.body, {
        headers: {
          "Content-Type": webp ? "image/webp" : "image/jpeg",
          "Cache-Control": "public, max-age=31536000, immutable",
          ETag: '"' + asset.sha256 + '"',
        },
      });
      if (cache) {
        const promise = cache.put(key, response.clone());
        if (ctx?.waitUntil) ctx.waitUntil(promise);
        else await promise;
      }
      cacheStatus = "MISS";
    }
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    headers.set("X-K4-Revision", revision);
    headers.set("X-K4-Image-Source", "r2");
    headers.set("X-K4-R2-Cache", cacheStatus);
    headers.set("X-Content-Type-Options", "nosniff");
    return {
      revision,
      sourceUrls,
      browserProof:{kind:'prepared-current-r2',slot,revision,etag:'"'+asset.sha256+'"',contentType:webp?'image/webp':'image/jpeg',validatedAt},
      response: new Response(response.body, { status: 200, headers }),
    };
  } catch {
    return route.format === "webp" ? { response: unavailable() } : null;
  }
}
