import {publishPublicDisplay} from './public-display.js';
import {reserveStorage} from './cloud/storage.js';
const ZONE='bb6ab9b09eedd5be046ef4940b4ffe20';
export function nativePurgePrefixes(imageKey){
 if(!/^i-[A-Za-z0-9]+$/.test(imageKey))throw Error('Invalid artwork purge');
 return ['www.k4studios.com','k4studios.com','image-origin.k4studios.com'].map(host=>`${host}/img/${imageKey}/`);
}
export async function publishNativeImage(env,pointer,{assertLease=async()=>{},fetcher=fetch,storage=reserveStorage}={}){
 if(!env.IMAGE_PUBLIC_DISPLAY)return {enabled:false,changed:[]};
 if(!env.IMAGE_PUBLIC_PURGE_TOKEN)throw Error('Native cache purge is not configured');
 const source=env.IMAGE_REGISTRY,key=`manager/native/purge/${pointer.imageId}.json`;
 const pending=await(await source.get(key))?.json();
 const save=body=>source.put(key,JSON.stringify(body),{httpMetadata:{contentType:'application/json'}});
 const purge=async()=>{
  await assertLease();
  const response=await fetcher(`https://api.cloudflare.com/client/v4/zones/${ZONE}/purge_cache`,{method:'POST',headers:{Authorization:'Bearer '+env.IMAGE_PUBLIC_PURGE_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({prefixes:nativePurgePrefixes(pointer.imageId)}),signal:AbortSignal.timeout(30000)});
  if(!response.ok){await response.body?.cancel();throw Error('Native targeted purge failed; repair remains pending');}
  const result=await response.json();if(result.success!==true)throw Error('Native targeted purge failed; repair remains pending');
  await save({state:'complete',imageKey:pointer.imageId,revision:pointer.active.checksum+':r'+pointer.active.serial,completedAt:new Date().toISOString()});
 };
 const result=await publishPublicDisplay(pointer,{source,destination:env.IMAGE_PUBLIC_DISPLAY,assertLease,purge,
  beforeWrite:async changes=>{await assertLease();await storage(env,changes.reduce((sum,item)=>sum+item.asset.bytes+16384,0));await save({state:'pending',imageKey:pointer.imageId,revision:pointer.active.checksum+':r'+pointer.active.serial,createdAt:new Date().toISOString()});}});
 // A prior attempt may have written correct bytes and then failed to purge.
 // Retrying must drain the marker even when no further copy is necessary.
 if(!result.changed.length&&pending?.state==='pending')await purge();
 // A verified repair resolves its cached administrative incident. Ordinary
 // visitor requests never read or write this audit record.
 const audit=await(await source.get('manager/native/delivery-audit.json'))?.json();
 if(audit?.missing?.some(item=>item.imageId===pointer.imageId)){
  const resolved=audit.missing.find(item=>item.imageId===pointer.imageId);
  const missing=audit.missing.filter(item=>item.imageId!==pointer.imageId);
  await source.put('manager/native/delivery-audit.json',JSON.stringify({...audit,missing,missingImages:missing.length,present:audit.present+resolved.slots.length,resolvedAt:new Date().toISOString()}),{httpMetadata:{contentType:'application/json'}});
 }
 return {...result,enabled:true};
}
