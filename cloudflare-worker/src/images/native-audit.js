// Authenticated administration only. No visitor import, polling or scheduled work.
import {NATIVE_DISPLAY_SLOTS,publicDisplayKey} from './public-display.js';
import {isNamedGallery} from './acquisition.js';
export const NATIVE_AUDIT_KEY='manager/native/delivery-audit.json';
export async function auditNativeDisplay(bucket,catalog){
 if(!bucket||!catalog?.images||!Array.isArray(catalog.galleries))throw Error('Native delivery audit is not configured');
 const physical=new Map();let cursor,pages=0;const seen=new Set();
 do{
  const result=await bucket.list({prefix:'img/',limit:1000,include:['httpMetadata'],...(cursor?{cursor}:{})});pages++;
  for(const object of result.objects)physical.set(object.key,object);
  cursor=result.truncated?result.cursor:undefined;
  if(result.truncated&&(!cursor||seen.has(cursor)))throw Error('Native inventory pagination is incomplete');
  if(cursor)seen.add(cursor);if(pages>100)throw Error('Native inventory exceeds bounded audit scope');
 }while(cursor);
 const missing=[];let images=0,expected=0,present=0;
 for(const [imageId,members] of Object.entries(catalog.images)){
  if(!/^i-[A-Za-z0-9]+$/.test(imageId)||!Array.isArray(members))throw Error('Invalid named image catalog');
  const galleries=members.map(index=>catalog.galleries[index]);
  if(!galleries.length||galleries.some(g=>!isNamedGallery(g)||/^\/?Other\/Expeditions(?:\/|$)/i.test(g)))throw Error('Image outside permanent audit scope');
  images++;const slots=[];
  for(const size of NATIVE_DISPLAY_SLOTS){
   expected++;const object=physical.get(publicDisplayKey(imageId,size));
   if(object&&object.size>0&&object.httpMetadata?.contentType==='image/webp')present++;
   else slots.push(size);
  }
  if(slots.length)missing.push({imageId,slots,reason:'Public delivery file missing or invalid: '+slots.map(s=>s.toUpperCase()).join(', '),gallery:galleries[0],imageUrl:'https://www.k4studios.com/'+galleries[0]+'/'+imageId,deliveryIncident:true});
 }
 return {checkedAt:new Date().toISOString(),images,expected,present,missing,missingImages:missing.length,listPages:pages};
}
