import { getK4MerchantReturnPolicy, getSketchOfferShippingDetails } from '../data/commerceResolver.js';

export function withSelectedMerchantOffer(commerce, offer) {
  const price = Number(offer?.price);
  if (!commerce || !offer?.productKey || !offer.link || !Number.isFinite(price) || price <= 0 || price !== Number(offer.product?.unitPrice))
    throw Error('Selected Merchant offer must match its catalog product');
  const schema = {
    '@type': 'Offer',
    '@id': offer.link + '#offer',
    url: offer.link,
    price,
    priceCurrency: offer.currency || 'USD',
    availability: offer.availability === 'out_of_stock' ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
    itemCondition: 'https://schema.org/NewCondition',
    seller: { '@id': 'https://www.k4studios.com/#organization' },
    hasMerchantReturnPolicy: getK4MerchantReturnPolicy(),
    ...(offer.seriesKey === 'sketch' ? { shippingDetails: getSketchOfferShippingDetails() } : {}),
  };
  return { ...commerce, pageUrl: offer.link, schema, merchantOffer: schema, selectedMerchantOffer: offer };
}

export function buildSelectedMerchantProduct(data, imageUrl) {
  const commerce = data?.commerce, offer = commerce?.selectedMerchantOffer;
  if (!offer) return null;
  return {
    '@type': 'Product',
    '@id': offer.link + '#product',
    name: `${data.title || 'Fine Art Photograph'} - ${offer.product.seriesLabel} ${offer.size}`,
    description: offer.product.description || data.description,
    sku: offer.id,
    inProductGroupWithID: offer.groupId,
    size: offer.size,
    material: offer.material,
    image: imageUrl,
    url: offer.link,
    brand: { '@type': 'Brand', name: 'K4 Studios' },
    mainEntityOfPage: { '@type': 'WebPage', '@id': offer.link },
    offers: commerce.schema,
  };
}
