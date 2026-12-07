import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getDirectChapterConfig } from '../../../src/data/chapterDirectConfigs.js';
import { getMerchantOffersForImage, getEngrainedMerchantOffersForImage } from '../../../src/data/commerce/merchantOffers.js';
import { listMerchantLandingVariants } from '../../../src/data/commerce/merchantInventory.js';
import { getExpeditionProducts } from '../../../src/data/commerce/catalog.js';
import { findSeriesId } from '../../../src/data/seriesAvailability.js';
import { getSizeCount } from '../../../src/data/editionPolicy.js';
import { buildSharedProductGroup } from '../../../src/lib/commerce/sharedProductGroup.mjs';

// Astro relocates this module into its output chunks; do not resolve source
// files relative to the compiled import.meta.url.
export const root = process.env.K4_POC_ROOT || process.cwd();
export const output = path.join(root, 'tmp/shared-products');
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
let pending;
export function getProofCases() {
  return pending ||= buildCases();
}
async function buildCases() {
  const baseline = read('docs/merchant-shared-rendering-baseline-2026-12-07.json');
  const registry = read('src/data/seriesRegistry.json');
  const engrainedState = read('public/data/engrainedData.json').items;
  const result = [], seen = new Set();
  const inventory = listMerchantLandingVariants();
  for (const sample of baseline.samples) {
    if (seen.has(sample.artworkPath)) continue;
    seen.add(sample.artworkPath);
    const galleryPath = sample.artworkPath.replace(/\/i-[^/]+$/, '');
    const id = sample.artworkPath.split('/').at(-1);
    const config = getDirectChapterConfig(galleryPath);
    const filename = path.resolve(root, 'src/components', config.galleryModulePath);
    const { galleryData } = await import(pathToFileURL(filename).href);
    let image = galleryData.find(x => x.id === id);
    if (sample.lane === 'engrained') image = { ...image, inventory: engrainedState.find(x => x.id === id)?.inventory };
    const canonicalUrl = 'https://www.k4studios.com' + sample.artworkPath;
    const offers = sample.lane === 'engrained'
      ? getEngrainedMerchantOffersForImage({ image, pageUrl: canonicalUrl })
      : getMerchantOffersForImage({ image, galleryPath, pageUrl: canonicalUrl });
    const record = registry.series?.[findSeriesId(id, galleryPath, registry)];
    const remainingByKey = Object.fromEntries(offers.filter(o => o.product.editionLimit).map(o => [o.productKey,
      Math.max(0, o.product.editionLimit - getSizeCount(record?.editionData?.[o.seriesKey]?.soldBySize, o.size))]));
    if (sample.lane === 'engrained') {
      // The feed already groups this wood edition with paper editions of the
      // linked photograph. Keep those IDs and use one canonical family page.
      const family = inventory.filter(entry => entry.offer.groupId === offers[0]?.groupId);
      const paper = family.find(entry => entry.offer.seriesKey !== 'engrained');
      if (paper) {
        const paperConfig = getDirectChapterConfig(paper.galleryPath);
        const paperData = (await import(pathToFileURL(path.resolve(root, 'src/components', paperConfig.galleryModulePath)).href)).galleryData;
        const paperImage = paperData.find(row => row.id === paper.image.id);
        const paperOffers = getMerchantOffersForImage({ image: paperImage, galleryPath: paper.galleryPath, pageUrl: paper.chapterUrl });
        const woodOffers = offers.map(offer => ({ ...offer, cartImage: { id: image.id, title: image.title, src: `/img/${image.id}/m.jpg` } }));
        const paperRecord = registry.series?.[findSeriesId(paperImage.id, paper.galleryPath, registry)];
        const remaining = Object.fromEntries(paperOffers.filter(offer => offer.product.editionLimit).map(offer => [offer.productKey,
          Math.max(0, offer.product.editionLimit - getSizeCount(paperRecord?.editionData?.[offer.seriesKey]?.soldBySize, offer.size))]));
        for (const offer of woodOffers) remaining[offer.productKey] = Math.max(0, offer.product.editionLimit - Number(image.inventory?.sold || 0));
        const group = buildSharedProductGroup({ image: paperImage, canonicalUrl: paper.chapterUrl, offers: [...paperOffers, ...woodOffers], remainingByKey: remaining });
        result.push({ lane: sample.lane, route: new URL(paper.chapterUrl).pathname, galleryPath: paper.galleryPath,
          image: paperImage, galleryData: paperData, group,
          legacy: { route: sample.artworkPath, galleryPath, image, galleryData } });
        continue;
      }
    }
    const group = buildSharedProductGroup({ image, canonicalUrl, offers, remainingByKey });
    result.push({ lane: sample.lane, route: sample.artworkPath, galleryPath, image, galleryData, group });
  }
  // Controlled local future-state fixtures; no source data or published feed is edited.
  const limited = result.find(x => x.lane === 'chronicle');
  const others = limited.galleryData.filter(x => x.id !== limited.image.id && ['show', 'normal'].includes(x.visibility));
  for (const [index, kind] of ['sold-out', 'retired'].entries()) {
    const image = { ...others[index] };
    const route = limited.galleryPath + '/' + image.id;
    const offers = limited.group.offers.map(o => ({ ...o, id: `${image.id}-${o.productKey}`,
      groupId: image.id, availability: kind === 'sold-out' ? 'out_of_stock' : o.availability }));
    if (kind === 'retired') image.retired = true;
    result.push({ ...limited, lane: kind, route, image,
      group: buildSharedProductGroup({ image, canonicalUrl: 'https://www.k4studios.com' + route, offers,
        remainingByKey: kind === 'sold-out' ? Object.fromEntries(offers.map(o => [o.productKey, 0])) : {} }),
      fixture: 'Simulated future state only; never published.' });
  }
  const expedition = read('src/data/Other/Expeditions/registry.json')[0];
  const saved = read('src/data/Other/Expeditions/gallerySnapshots.generated.json').galleries[expedition.slug];
  const graduated = read(expedition.sourceDataset.replace(/\.mjs$/, '.graduated.json'));
  const images = saved.images.filter(x => !graduated['i-' + x.key]).slice(0, 3).map((x, index) => ({ id: 'i-' + x.key, title: x.title,
    description: x.title, src: x.srcL, srcM: x.thumbnailUrl, visibility: 'show', sortOrder: index,
    width: x.width, height: x.height, availableSeries: ['foundation'], _hasSeriesOverride: true }));
  const expGallery = '/Other/Expeditions/' + expedition.slug;
  for (const [index, lane] of ['expedition', 'graduated'].entries()) {
    const image = images[index], route = expGallery + '/' + image.id;
    const offers = getExpeditionProducts(expedition.slug).map(product => ({ id: `${image.id}-${product.productKey}`,
      groupId: `${expedition.slug}-${image.id}`, productKey: product.productKey, seriesKey: product.seriesKey,
      seriesLabel: product.seriesLabel, size: product.size, material: product.medium, finish: product.finish,
      price: product.unitPrice, currency: product.currency, availability: 'in_stock', product }));
    const release = lane === 'graduated' ? { href: expedition.graduationHref } : null;
    result.push({ lane, route, galleryPath: expGallery, image, galleryData: images, expeditionSlug: expedition.slug,
      group: buildSharedProductGroup({ image, canonicalUrl: 'https://www.k4studios.com' + route, offers, release }),
      fixture: 'Storefront regression only. Expeditions are excluded from every Merchant candidate.' });
  }
  return result;
}
