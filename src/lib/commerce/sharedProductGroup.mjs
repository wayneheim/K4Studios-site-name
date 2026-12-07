// Shared, public-only view model. No API calls and no pricing from URL input.
import { buildCartItem } from '../../data/commerce/catalog.js';

export const PRINT_PARAMETER = 'print';
const SITE = 'https://www.k4studios.com';
const unavailable = new Set(['hide', 'hidden', 'ghost', 'none', 'non', 'offline', 'sold', 'sold-out', 'unavailable']);

export function selectionUrl(canonical, productKey) {
  const url = new URL(canonical, SITE);
  url.search = '';
  url.hash = '';
  url.searchParams.set(PRINT_PARAMETER, productKey);
  return url.href;
}

export function buildSharedProductGroup({ image, canonicalUrl, offers, release = null, remainingByKey = {}, offerPolicies = {} }) {
  const canonical = new URL(canonicalUrl, SITE);
  canonical.search = '';
  canonical.hash = '';
  const retired = image?.retired === true || unavailable.has(String(image?.visibility || 'show').toLowerCase())
    || unavailable.has(String(image?.availability || '').toLowerCase());
  const publicOffers = (release || retired ? [] : offers).map(offer => {
    const price = Number(offer.price);
    if (!offer.id || !offer.groupId || !offer.productKey || !Number.isFinite(price) || price <= 0
        || price !== Number(offer.product?.unitPrice) || !offer.product.checkoutEnabled)
      throw Error('An authoritative offer and catalog product must agree before publishing.');
    const remaining = remainingByKey[offer.productKey] ?? offer.remaining ?? offer.product.editionLimit ?? null;
    const available = offer.availability !== 'out_of_stock' && (remaining === null || remaining > 0);
    // Explicit allowlist: never serialize fulfillment URLs or private catalog state.
    const { productKey, seriesKey, seriesLabel, size, finish, medium, currency, unitPrice,
      description, edition, editionLimit, catalogScope, expeditionSlug, engrainedId, shippingRateKey } = offer.product;
    const product = { productKey, seriesKey, seriesLabel, size, finish, medium, currency, unitPrice,
      description, edition, editionLimit, catalogScope, expeditionSlug, engrainedId, shippingRateKey, checkoutEnabled: true };
    return { id: offer.id, groupId: offer.groupId, productKey, seriesKey, seriesLabel, size: offer.size,
      material: offer.material, finish: offer.finish, price, currency: offer.currency || 'USD',
      availability: available ? 'in_stock' : 'out_of_stock', remaining,
      cartImage: offer.cartImage ? { id: offer.cartImage.id, title: offer.cartImage.title, src: offer.cartImage.src } : null,
      maxQuantity: available ? Math.min(10, remaining === null ? 10 : remaining) : 0,
      url: selectionUrl(canonical.href, productKey), product };
  });
  const keys = new Set(publicOffers.map(x => x.productKey));
  if (keys.size !== publicOffers.length) throw Error('Duplicate print selection key.');
  const groupIds = new Set(publicOffers.map(x => x.groupId));
  if (groupIds.size > 1) throw Error('One artwork ProductGroup must have a consistent group ID.');
  const groupId = publicOffers[0]?.groupId || image.linkedImageId || image.id;
  const group = {
    canonicalUrl: canonical.href, imageId: image.id, groupId, title: image.title || image.id,
    offers: publicOffers, release, retired,
  };
  group.schema = publicOffers.length ? {
    '@context': 'https://schema.org', '@type': 'ProductGroup', '@id': canonical.href + '#product-group',
    productGroupID: groupId, name: group.title, description: image.description || group.title,
    brand: { '@type': 'Brand', name: 'K4 Studios' }, url: canonical.href,
    variesBy: ['https://schema.org/size', 'https://schema.org/material'],
    hasVariant: publicOffers.map(offer => ({
      '@type': 'Product', '@id': canonical.href + '#product-' + encodeURIComponent(offer.productKey),
      sku: offer.id, inProductGroupWithID: groupId,
      name: `${group.title} — ${offer.seriesLabel} ${offer.size} ${offer.finish || ''}`.trim(),
      description: offer.product.description || image.description || group.title,
      image: new URL(offer.cartImage?.src || image.src || image.srcM || image.srcL, SITE).href,
      size: offer.size, material: offer.material,
      url: offer.url, brand: { '@type': 'Brand', name: 'K4 Studios' },
      offers: { '@type': 'Offer', '@id': offer.url + '#offer', url: offer.url,
        price: offer.price, priceCurrency: offer.currency,
        availability: 'https://schema.org/' + (offer.availability === 'in_stock' ? 'InStock' : 'OutOfStock'),
        itemCondition: 'https://schema.org/NewCondition', seller: { '@id': SITE + '/#organization' },
        ...offerPolicies.common,
        ...offerPolicies.bySeries?.[offer.seriesKey],
      },
    })),
  } : null;
  return group;
}

export function resolvePrintSelection(urlValue, group) {
  const url = new URL(urlValue, SITE);
  const parameters = url.searchParams.getAll(PRINT_PARAMETER);
  const legacy = url.pathname.match(/\/print\/([^/]+)\/?$/);
  if (parameters.length > 1) return { status: 'unavailable', requestedKey: parameters.join(',') };
  let key = parameters[0];
  if (key === undefined && legacy) {
    try { key = decodeURIComponent(legacy[1]); } catch { key = ''; }
  }
  if (group.release) return { status: 'released', requestedKey: key, href: group.release.href };
  if (group.retired) return { status: 'unavailable', requestedKey: key ?? null };
  if (key === undefined) return { status: 'ordinary', requestedKey: null };
  const offer = group.offers.find(x => x.productKey === key);
  if (!offer) return { status: 'unavailable', requestedKey: key };
  return { status: offer.availability === 'in_stock' ? 'selected' : 'sold-out', requestedKey: key, offer };
}

export function chapterNavigationUrl(current, pathname, sameArtwork) {
  const url = new URL(current, SITE);
  url.pathname = pathname;
  if (!sameArtwork) url.searchParams.delete(PRINT_PARAMETER);
  return url.pathname + url.search + url.hash;
}

export function legacyPrintRedirect(current, canonicalPath = null) {
  const url = new URL(current, SITE);
  const match = url.pathname.match(/^(.*\/i-[A-Za-z0-9]+)\/print\/([^/]+)\/?$/);
  if (!match) return null;
  if (canonicalPath && (!canonicalPath.startsWith('/') || canonicalPath.startsWith('//') || /[?#\\]/.test(canonicalPath)))
    throw Error('Redirect target must be an approved canonical artwork path.');
  url.pathname = canonicalPath || match[1];
  try { url.searchParams.set(PRINT_PARAMETER, decodeURIComponent(match[2])); } catch { return null; }
  return url.pathname + url.search + url.hash;
}

export function sharedFeedItems(group) {
  return group.offers.filter(offer => offer.product.catalogScope !== 'expedition').map(offer => ({ id: offer.id, item_group_id: offer.groupId,
    link: offer.url, price: offer.price.toFixed(2) + ' ' + offer.currency,
    availability: offer.availability, size: offer.size, material: offer.material }));
}

export function selectedCartItem(group, key, image, quantity = 1) {
  const selection = resolvePrintSelection(selectionUrl(group.canonicalUrl, key), group);
  if (selection.status !== 'selected') throw Error('The requested print is no longer available.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > selection.offer.maxQuantity)
    throw Error('Quantity exceeds current print availability.');
  return buildCartItem(selection.offer.product, selection.offer.cartImage || image, quantity);
}
