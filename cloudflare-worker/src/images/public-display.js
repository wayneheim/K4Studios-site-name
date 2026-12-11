import {IMAGE_PROFILE, validImageAsset} from './profiles.js';

export const NATIVE_DISPLAY_SLOTS=['s','m','l'];
const hash=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
export function publicDisplayKey(imageKey,size){
  if(!/^i-[A-Za-z0-9]+$/.test(imageKey)||!NATIVE_DISPLAY_SLOTS.includes(size))throw Error('Protected or invalid public derivative');
  return `img/${imageKey}/${size}.webp`;
}
export async function publicDisplayReady(pointer,bucket){
  if(!bucket)return true; // Existing Worker-only deployment is unchanged.
  const revision=`${pointer?.active?.checksum}:r${pointer?.active?.serial}`;
  for(const size of NATIVE_DISPLAY_SLOTS){
    const asset=pointer?.active?.assets?.[size];if(!asset)return false;
    const object=await bucket.head(publicDisplayKey(pointer.imageId,size));
    if(!object||object.size!==asset.bytes||object.httpMetadata?.contentType!=='image/webp'||object.customMetadata?.sha256!==asset.sha256||object.customMetadata?.revision!==revision)return false;
  }
  return true;
}
export async function publishPublicDisplay(pointer,{source,destination,assertLease=async()=>{},purge,beforeWrite=async()=>{}}){
  if(pointer?.galleries?.some(g=>/^\/?Other\/Expeditions(?:\/|$)/i.test(g)))throw Error('Expedition images must not be copied to R2 public delivery');
  if(!destination||!source||!purge)throw Error('Public publisher is not configured');
  const revision=`${pointer?.active?.checksum}:r${pointer?.active?.serial}`;
  if(pointer?.source?.checksum!==pointer?.active?.checksum||pointer?.source?.serial!==pointer?.active?.serial)throw Error('Unpublished source revision');
  const changes=[];
  for(const size of NATIVE_DISPLAY_SLOTS){
    const asset=pointer.active.assets?.[size];
    if(!validImageAsset(asset,pointer.imageId,pointer.active.checksum,size,IMAGE_PROFILE)||asset.watermarked!==false)throw Error('Public source policy not verified');
    const key=publicDisplayKey(pointer.imageId,size),existing=await destination.head(key);
    if(existing?.size===asset.bytes&&existing.httpMetadata?.contentType==='image/webp'&&existing.customMetadata?.sha256===asset.sha256&&existing.customMetadata?.revision===revision)continue;
    const object=await source.get(asset.key);if(!object)throw Error(`Missing source ${pointer.imageId}/${size}`);
    const bytes=await object.arrayBuffer();
    if(bytes.byteLength!==asset.bytes||await hash(bytes)!==asset.sha256)throw Error('Public source integrity failed');
    const signature=new TextDecoder().decode(new Uint8Array(bytes).slice(0,12));
    if(!signature.startsWith('RIFF')||!signature.endsWith('WEBP'))throw Error('Public MIME mismatch');
    changes.push({key,size,asset,bytes});
  }
  // Validate every input before overwriting any stable public key. Protected
  // XL/src/X2 and the private registry can never be copied through this API.
  const changed=[];
  if(changes.length)await beforeWrite(changes);
  for(const item of changes){
    await assertLease();
    await destination.put(item.key,item.bytes,{httpMetadata:{contentType:'image/webp',cacheControl:'public, max-age=86400, must-revalidate'},customMetadata:{sha256:item.asset.sha256,revision,width:String(item.asset.width),height:String(item.asset.height)}});
    const verify=await destination.get(item.key);
    if(!verify||await hash(await verify.arrayBuffer())!==item.asset.sha256)throw Error('Public read-back verification failed');
    changed.push({imageKey:pointer.imageId,size:item.size,key:item.key,sha256:item.asset.sha256,revision});
  }
  // Prefix purge uses the post-rewrite origin prefix. All semantic aliases
  // collapse into the same artwork directory, including query variants.
  if(changed.length)await purge(changed);
  return {changed,required:NATIVE_DISPLAY_SLOTS.length};
}
