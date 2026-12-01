import fs from 'node:fs';
import path from 'node:path';
import {namedImagePlan} from './named-image-plan.mjs';
export function eligibilityFromPlan(plan){
 const galleries=plan.galleries.map(g=>g.id),index=new Map(galleries.map((g,i)=>[g,i]));
 return {version:1,galleries,images:Object.fromEntries(plan.images.map(image=>[image.id,image.galleries.map(g=>index.get(g))]))};
}
export function cloudCatalogFromPlan(plan){
 const catalog=eligibilityFromPlan(plan);
 return {...catalog,sizes:Object.fromEntries(plan.images.map(image=>[image.id,Object.fromEntries(['s','m','l','xl'].map(slot=>[slot,String(image.sources[slot]||'').match(/\/(S|M|L|XL)\//)?.[1]||slot.toUpperCase()]))]))};
}
export async function refreshImageEligibility(root){
 const plan=await namedImagePlan(root),catalog=eligibilityFromPlan(plan),file=path.join(root,'src/data/imageDeliveryReady.json');
 const previous=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{version:1,enabled:false,acquisitionEnabled:false,images:{}};
 const changed=JSON.stringify(previous.eligibleImages)!==JSON.stringify(catalog.images)||JSON.stringify(previous.galleries)!==JSON.stringify(catalog.galleries);
 if(changed){
  // Catalog generation is metadata-only. Preserve activation decisions and
  // previously verified readiness; never enroll, convert, or upload here.
  const next={...previous,galleries:catalog.galleries,eligibleImages:catalog.images};
  fs.writeFileSync(file,JSON.stringify(next,null,2)+'\n');
 }
 fs.writeFileSync(path.join(root,'public/image-delivery-catalog.json'),JSON.stringify(cloudCatalogFromPlan(plan))+'\n');
 return {images:plan.imageCount,galleries:plan.galleries.length,changed};
}
