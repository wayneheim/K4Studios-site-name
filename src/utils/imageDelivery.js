import readiness from "../data/imageDeliveryReady.json";

const configured = import.meta.env?.PUBLIC_IMAGE_R2_ENABLED === "true";
export const IMAGE_DELIVERY_NAMESPACE = "r2-20261129";

export function normalizeImageDeliveryUrl(value, options = {}) {
  if (!value || typeof value !== "string") return value;
  let url;
  try {
    url = new URL(value, options.origin || "https://www.k4studios.com");
  } catch {
    return value;
  }
  const match = url.pathname.match(/^\/img\/(i-[A-Za-z0-9]+)\/(.+)$/);
  if (!match || !/\.jpe?g$/i.test(url.pathname)) return value;
  const explicit = match[2].match(/^(s|m|l|xl|src)(?:\/|\.jpe?g$)/i);
  return selectImageDeliveryUrl(
    match[1],
    explicit ? explicit[1].toLowerCase() : "l",
    value,
    options,
  );
}

export function selectImageDeliveryUrl(imageId, size, jpegUrl, options = {}) {
  const enabled = options.enabled ?? configured;
  const registry = options.registry ?? readiness;
  const eligible = registry.acquisitionEnabled === true && Array.isArray(registry.eligibleImages?.[imageId]);
  if (!enabled || registry.enabled === false || (!registry.images?.[imageId] && !eligible))
    return jpegUrl;
  const entry = registry.images?.[imageId];
  const slot = size === "src" ? "xl" : size;
  const asset = entry?.variants?.[slot];
  if (!eligible && (!asset || !/^[a-f0-9]{32}$/.test(entry?.checksum || ""))) return jpegUrl;
  const parsed = new URL(jpegUrl, "https://www.k4studios.com");
  if(options.forceJpeg||entry?.workerFallbackSizes?.includes(slot))parsed.searchParams.set('__k4format','jpeg');
  if (!options.forceJpeg && !entry?.workerFallbackSizes?.includes(slot) && ["s", "m", "l"].includes(slot))
    parsed.pathname = parsed.pathname.replace(/\.jpe?g$/i, ".webp");
  // A new delivery namespace avoids reusing already-stored one-year browser JPEGs.
  // Revision changes are resolved by the Worker; outward URLs stay revalidating.
  parsed.searchParams.set("__k4delivery", IMAGE_DELIVERY_NAMESPACE);
  return /^https?:\/\//i.test(jpegUrl)
    ? parsed.href
    : parsed.pathname + parsed.search + parsed.hash;
}

export function imageJpegFallbackUrl(
  value,
  origin = "https://www.k4studios.com",
) {
  let url;
  try {
    url = new URL(value, origin);
  } catch {
    return null;
  }
  if (
    !/^\/img\/(?:OG-|TW-|PN-|SD-)?i-[A-Za-z0-9-]+\//.test(url.pathname) ||
    !/\.webp$/i.test(url.pathname)
  )
    return null;
  if (
    ![new URL(origin).hostname, "www.k4studios.com", "k4studios.com"].includes(
      url.hostname,
    )
  )
    return null;
  url.pathname = url.pathname.replace(/\.webp$/i, ".jpg");
  // Keep an intentional JPEG recovery out of native JPEG-to-WebP redirects.
  url.searchParams.set('__k4format','jpeg');
  url.searchParams.set("__k4delivery", IMAGE_DELIVERY_NAMESPACE);
  return url.href;
}

export function installImageDeliveryFallback(document, origin) {
  const recovered = new WeakMap();
  function rewriteSet(value) {
    return String(value || "")
      .split(",")
      .map((candidate) => {
        const parts = candidate.trim().split(/\s+/),
          fallback = imageJpegFallbackUrl(parts[0], origin);
        return fallback
          ? [fallback, ...parts.slice(1)].join(" ")
          : candidate.trim();
      })
      .join(", ");
  }
  function recover(image) {
    if (image?.tagName !== "IMG") return;
    const requested = image.currentSrc || image.src;
    // Preview components declare L as a final fallback. Prefer the same-size
    // JPEG first when a ready WebP fails; never request L speculatively.
    const jpegFallback = imageJpegFallbackUrl(requested, origin);
    const declaredFallback = image.getAttribute?.('data-k4-fallback-src');
    let sizeFallback = null;
    if (!jpegFallback && declaredFallback) {
      try {
        const current = new URL(requested, origin);
        // A declared L fallback may itself prefer WebP. Use its JPEG here so
        // this recovery never loops through a second missing WebP candidate.
        const next = new URL(imageJpegFallbackUrl(declaredFallback, origin) || declaredFallback, origin);
        const currentImage = current.pathname.match(/^\/img\/(i-[A-Za-z0-9]+)\/m(?:\/|\.jpe?g$)/i);
        const nextImage = next.pathname.match(/^\/img\/(i-[A-Za-z0-9]+)\/(.+)$/i);
        const nextIsLarge = nextImage && (/^l(?:\/|\.jpe?g$)/i.test(nextImage[2]) || (!/^(?:s|m|xl|src|x2)(?:\/|\.)/i.test(nextImage[2]) && /\.jpe?g$/i.test(nextImage[2])));
        if (current.origin === new URL(origin).origin && next.origin === current.origin && currentImage && nextImage?.[1] === currentImage[1] && nextIsLarge) sizeFallback = next.href;
      } catch {}
    }
    const fallback = jpegFallback || sizeFallback;
    if (!fallback) return;
    const previous = recovered.get(image);
    if (previous?.requested === requested && image.src === previous.fallback)
      return;
    recovered.set(image, { requested, fallback });
    const picture = image.closest("picture");
    picture?.querySelectorAll("source[srcset]").forEach((source) => {
      if (jpegFallback) {
        source.srcset = rewriteSet(source.srcset);
        if (source.type === "image/webp") source.type = "image/jpeg";
      } else source.removeAttribute('srcset');
    });
    if (image.srcset) {
      if (jpegFallback) image.srcset = rewriteSet(image.srcset);
      else image.removeAttribute('srcset');
    }
    image.src = fallback;
  }
  document.addEventListener("error", (event) => recover(event.target), true);
  for (const image of document.images)
    if (image.complete && !image.naturalWidth) recover(image);
  return recover;
}
