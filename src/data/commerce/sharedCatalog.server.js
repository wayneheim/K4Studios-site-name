// Build-time only. Never import this module into a browser component.
import {listCanonicalMerchantArtwork,listMerchantLandingVariants} from './merchantInventory.js';
import registry from '../seriesRegistry.json' with {type:'json'};
import editionState from '../editionState.json' with {type:'json'};
import {getSizeCount} from '../editionPolicy.js';
import {getK4MerchantReturnPolicy,getSketchOfferShippingDetails} from './merchantPolicies.mjs';
import {buildSharedProductGroup} from '../../lib/commerce/sharedProductGroup.mjs';
import architecture from './merchantArchitecture.json' with {type:'json'};
export const excludedMerchantPath = value => /(?:^|\/)(?:Engrained|Expeditions|Archive|Archives|Archived)(?:\/|$)/i.test(value);
export const sharedMerchantEnabled = () => (process.env.K4_MERCHANT_ARCHITECTURE || architecture.mode) === 'shared';
export const merchantQueryCompatibilityEnabled = () => process.env.K4_MERCHANT_QUERY_COMPAT === '1';
let cached;
export function getSharedMerchantCatalog() {
  if(cached)return cached;
  const records=listCanonicalMerchantArtwork().filter(row=>!excludedMerchantPath(row.galleryPath));
  const artworkById=new Map(records.map(row=>[row.image.id,row]));
  const variants=listMerchantLandingVariants().filter(row=>!excludedMerchantPath(row.galleryPath));
  const families=new Map();
  for(const entry of variants) {
    if(!families.has(entry.offer.groupId))families.set(entry.offer.groupId,[]);
    families.get(entry.offer.groupId).push(entry);
  }
  const groups=new Map(),byImageId=new Map(),byOfferId=new Map(),legacyPaths=new Map();
  for(const [groupId,entries] of families) {
    const primary=artworkById.get(groupId)||entries.find(entry=>entry.offer.seriesKey!=='engrained')||entries[0];
    const remainingByKey={};
    const offers=entries.map(entry=>{
      const offer=entry.offer;
      if(offer.product.editionLimit) {
        const sold=offer.seriesKey==='engrained'
          ? Number(entry.image.inventory?.sold ?? editionState[entry.image.id+':engrained']?.sold ?? 0)
          : getSizeCount(registry.series?.[offer.seriesId]?.editionData?.[offer.seriesKey]?.soldBySize,offer.size);
        remainingByKey[offer.productKey]=Math.max(0,offer.product.editionLimit-sold);
      }
      return {...offer,cartImage:{id:entry.image.id,title:entry.image.title,src:`https://www.k4studios.com/img/${entry.image.id}/m.jpg`}};
    });
    const group=buildSharedProductGroup({image:primary.image,canonicalUrl:primary.chapterUrl,offers,remainingByKey,
      offerPolicies:{common:{hasMerchantReturnPolicy:getK4MerchantReturnPolicy()},bySeries:{sketch:{shippingDetails:getSketchOfferShippingDetails()}}}});
    groups.set(groupId,group);byImageId.set(primary.image.id,group);
    for(const entry of entries) {
      if(byOfferId.has(entry.offer.id))throw Error('Duplicate Merchant offer: '+entry.offer.id);
      byImageId.set(entry.image.id,group);
      const offer=group.offers.find(offer=>offer.id===entry.offer.id);
      byOfferId.set(offer.id,{group,offer,entry});legacyPaths.set(new URL(entry.offer.link).pathname,offer.url);
    }
  }
  cached={groups,byImageId,byOfferId,legacyPaths,variants};return cached;
}
export function getSharedGroupForChapter(imageId,galleryPath) {
  if((!sharedMerchantEnabled()&&!merchantQueryCompatibilityEnabled())||excludedMerchantPath(galleryPath))return null;
  return getSharedMerchantCatalog().byImageId.get(imageId)||null;
}
export function getSharedSelectionForChapter(imageId,galleryPath) {
  const group=getSharedGroupForChapter(imageId,galleryPath);if(!group)return null;
  const {schema,...selection}=group;
  // Aliases and wood display pages share a canonical family, while chapter
  // navigation still tracks the actual displayed image.
  return {...selection,imageId};
}
