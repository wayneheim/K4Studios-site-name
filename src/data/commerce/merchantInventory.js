import { galleryDataMap } from "../galleryMaps/MasterGalleryData.mjs";
import { preferredNativeNarrativePath } from '../../utils/nativeNarrativeRoutes.mjs';
import { galleryData as engrainedGalleryData } from "../Other/K4-Select-Series/Engrained/Engrained-Series.mjs";
import {
  MERCHANT_ENGRAINED_GALLERY_PATH,
  MERCHANT_SITE_URL,
  getEngrainedMerchantOffersForImage,
  getMerchantOffersForImage,
} from "./merchantOffers.js";

const ARCHIVE_PATH = /^\/Other\/Archive(?:\/|$)/i;

function visible(image) {
  const state = String(image?.visibility ?? "").trim().toLowerCase();
  return image?.id?.startsWith("i-")
    && image.id !== "i-k4studios"
    && ["show", "normal"].includes(state)
    && image?.hidden !== true
    && image?.show !== false;
}

export function listCanonicalMerchantArtwork() {
  const records = new Map();

  for (const [galleryPath, images] of Object.entries(galleryDataMap || {})) {
    if (!Array.isArray(images) || !galleryPath.startsWith('/Galleries/') || ARCHIVE_PATH.test(galleryPath)
        || /\/(?:Archive|Archives|Archived|Expeditions)(?:\/|$)/i.test(galleryPath)) continue;
    for (const image of images) {
      if (!visible(image)) continue;
      const current = records.get(image.id);
      if (current && !preferredNativeNarrativePath([galleryPath])) {
        continue;
      }
      const chapterUrl = `${MERCHANT_SITE_URL}${galleryPath}/${image.id}`;
      records.set(image.id, { image, allImages: images, galleryPath, chapterUrl });
    }
  }

  return [...records.values()].map((record) => {
    const bestCopy = record.allImages.filter((candidate) => candidate?.id === record.image.id).reduce((best, candidate) => {
      const score = (value) => Number(Boolean(value?.title)) * 4 + Number(Boolean(value?.description)) * 2 + Number(Boolean(value?.alt));
      return score(candidate) > score(best) ? candidate : best;
    }, record.image);
    return {
      ...record,
      image: {
        ...record.image,
        title: record.image.title || bestCopy.title,
        description: record.image.description || bestCopy.description,
        alt: record.image.alt || bestCopy.alt,
        story: record.image.story || bestCopy.story,
      },
    };
  });
}

export function listMerchantLandingVariants() {
  const variants = [];

  for (const record of listCanonicalMerchantArtwork()) {
    for (const offer of getMerchantOffersForImage({
      image: record.image,
      galleryPath: record.galleryPath,
      pageUrl: record.chapterUrl,
    })) {
      variants.push({ ...record, variantPath: offer.variantPath, productKey: offer.productKey, offer });
    }
  }

  for (const image of engrainedGalleryData || []) {
    if (!visible(image)) continue;
    const galleryPath = MERCHANT_ENGRAINED_GALLERY_PATH;
    const chapterUrl = `${MERCHANT_SITE_URL}${galleryPath}/${image.id}`;
    for (const offer of getEngrainedMerchantOffersForImage({ image, galleryPath, pageUrl: chapterUrl })) {
      variants.push({ image, allImages: engrainedGalleryData, galleryPath, chapterUrl, variantPath: offer.variantPath, productKey: offer.productKey, offer });
    }
  }

  return variants;
}

