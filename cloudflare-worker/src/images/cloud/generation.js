import {IMAGE_PROFILE,IMAGE_SLOTS,imageAssetLocation} from '../profiles.js';import {currentImageReady} from '../acquisition.js';
import {confirmedNominalDisplaySize} from '../display-dimensions.js';
import {inspectPhysicalAssets} from '../physical-assets.js';
import {publishNativeImage} from '../native-publisher.js';
import {createOwnerApi,imageSources,displayUrl,SIZE_FIELDS} from './smugmug.js';import {reserveTransforms,read} from './ledger.js';import {reserveStorage} from './storage.js';
export const sha256=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
const stream=bytes=>new Response(bytes).body;
const jsonBytes=value=>new TextEncoder().encode(JSON.stringify(value));
export async function prepareCloudImage(env,item,kind,policy,{api=createOwnerApi(env),fetcher=fetch,storage=reserveStorage,reserve=reserveTransforms,assertLease=async()=>{},publish=publishNativeImage}={}){
 if(item?.galleries?.some(g=>/^\/?Other\/Expeditions(?:\/|$)/i.test(g)))throw Error('Expedition images must remain on SmugMug');
 const bucket=env.IMAGE_REGISTRY,key='registry/'+item.id+'.json';let {object:previousObject,value:previous}=await read(bucket,key);
 const preparedKey='manager/native/prepared/'+item.id+'.json';
 const revision=p=>p?.active?`${p.active.checksum}:${p.active.serial}`:null;
 const promote=async(pointer,conversions)=>{
  await publish(env,pointer,{assertLease});
  await assertLease();await storage(env,jsonBytes(pointer).length);
  const saved=await bucket.put(key,JSON.stringify(pointer),{onlyIf:previousObject?{etagMatches:previousObject.etag}:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
  if(!saved)throw Error('Registry changed during preparation');
  const verified=(await read(bucket,key)).value;
  if(!currentImageReady(verified)||!IMAGE_SLOTS.every(slot=>verified.active.assets[slot].sha256===pointer.active.assets[slot].sha256))throw Error('R2 verification failed');
  await bucket.put(preparedKey,JSON.stringify({state:'complete',revision:revision(pointer),completedAt:new Date().toISOString()}),{httpMetadata:{contentType:'application/json'}});
  return {state:'ready',changed:true,conversions};
 };
 // A failed projection/purge must not discard a fully verified replacement
 // or let the already-ready shortcut republish the old generation on retry.
 const prepared=(await read(bucket,preparedKey)).value;
 if(prepared?.state==='prepared'&&currentImageReady(prepared.pointer)&&prepared.pointer.imageId===item.id&&
    [prepared.baseRevision,revision(prepared.pointer)].includes(revision(previous))&&
    (await inspectPhysicalAssets(bucket,prepared.pointer)).complete){
  const latest=(await api('/api/v2/image/'+item.id.slice(2),{_filter:'ImageKey,ArchivedMD5,Serial,LastUpdated'})).Response.Image;
  if(latest.ArchivedMD5===prepared.pointer.source.checksum&&latest.Serial===prepared.pointer.source.serial)return promote(prepared.pointer,0);
 }
 const physical=previous?.active?await inspectPhysicalAssets(bucket,previous):null;
 if(kind==='acquire'&&prepared?.state!=='prepared'&&currentImageReady(previous)&&physical.complete){await publish(env,previous,{assertLease});return {state:'ready',changed:false};}
 if(kind==='scan'&&!previous?.active)return {state:'skipped',changed:false};
 const {image,sources}=await imageSources(item.id,item.sizes,api),checksum=image.ArchivedMD5,serial=image.Serial;
 const sameRevision=currentImageReady(previous)&&previous.source.checksum===checksum&&previous.source.serial===serial;
 if(sameRevision&&physical.complete){await publish(env,previous,{assertLease});return {state:'ready',changed:false};}
 const urls=Object.fromEntries(IMAGE_SLOTS.map(slot=>[slot,sources[slot].Url]));urls.src=urls.xl;
 const source={checksum,serial,lastUpdated:image.LastUpdated,urls};
 // Keep the published source and generation together until all new bytes are
 // verified. A failed replacement must leave the last working revision live.
 if(Object.values(sources).some(size=>size.Watermarked!==false))throw Error(Object.values(sources).some(size=>size.Watermarked===true)?'Source derivative is watermarked':'Watermark status unavailable');
 const reusable=sameRevision?physical.present:{};
 const transformations=['s','m','l'].filter(slot=>!reusable[slot]).length;
 const reservation=transformations?await reserve(bucket,policy,Date.now(),transformations):{allowed:true};if(!reservation.allowed)return {state:'deferred',reason:reservation.reason,retryAt:reservation.retryAt};
 const assets={};
 for(const slot of IMAGE_SLOTS){if(reusable[slot]){assets[slot]=reusable[slot];continue;}let size=sources[slot];
  const download=async()=>{
   let url=displayUrl(size.Url,item.id);
   for(let redirect=0;redirect<5;redirect++){
    const response=await fetcher(url,{headers:{Accept:'image/jpeg','Cache-Control':'no-cache'},redirect:'manual',signal:AbortSignal.timeout(30000)});
    if([301,302,303,307,308].includes(response.status)){const next=response.headers.get('location');await response.body?.cancel();if(!next)throw Error('Invalid display redirect');url=displayUrl(new URL(next,url).href,item.id);continue;}
    if(!response.ok){await response.body?.cancel();throw Error('Display JPEG HTTP '+response.status);}
    if(Number(response.headers.get('content-length'))>10*1024*1024){await response.body?.cancel();throw Error('Display JPEG exceeds size limit');}
    const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.byteLength>10*1024*1024||bytes[0]!==255||bytes[1]!==216)throw Error('Source JPEG validation failed');
    const info=await env.IMAGES.info(stream(bytes));return {bytes,info};
   }throw Error('Display redirect limit');
  };
  let input=await download();
  if(input.info.width!==size.Width||input.info.height!==size.Height){
   const previousSize=size,beforeHash=await sha256(input.bytes);
   const field=SIZE_FIELDS[size.designator];const fresh=(await api(image.Uri+'!'+field.slice('Image'.length).toLowerCase())).Response[field];
   if(!fresh?.Url||fresh.Watermarked!==false)throw Error('Fresh display source unavailable');size={...fresh,designator:size.designator};displayUrl(size.Url,item.id);urls[slot]=size.Url;if(slot==='xl')urls.src=size.Url;
   input=await download();if(input.info.width!==size.Width||input.info.height!==size.Height){
    if(!confirmedNominalDisplaySize(previousSize,size,input.info,beforeHash,await sha256(input.bytes)))throw Error('Source JPEG validation failed');
    size={...size,apiNominalDimensions:{width:size.Width,height:size.Height},Width:input.info.width,Height:input.info.height};
   }
  }
  const quality=slot==='s'?60:slot==='m'?50:slot==='l'?75:null;
  let bytes=input.bytes;
  if(quality){
   try{const result=await env.IMAGES.input(stream(input.bytes)).output({format:'image/webp',quality});const response=result.response();bytes=new Uint8Array(await response.arrayBuffer());
    if(response.headers.get('Content-Type')!=='image/webp')throw Error('WebP conversion unavailable');
   }catch(error){const wrapped=Error(/9422/.test(error.message)?'Provider transformation allowance reached':'WebP conversion unavailable');wrapped.providerLimit=/9422/.test(error.message);throw wrapped;}
   if(new TextDecoder().decode(bytes.slice(0,4))!=='RIFF'||new TextDecoder().decode(bytes.slice(8,12))!=='WEBP')throw Error('Output validation failed');
   const output=await env.IMAGES.info(stream(bytes));if(output.width!==size.Width||output.height!==size.Height)throw Error('Output validation failed');
  }
  const asset={...imageAssetLocation(item.id,checksum,IMAGE_PROFILE,slot,size.Url),sha256:await sha256(bytes),width:size.Width,height:size.Height,bytes:bytes.byteLength,inputBytes:input.bytes.byteLength,...(size.apiNominalDimensions?{apiNominalDimensions:size.apiNominalDimensions}:{}),...(quality?{quality}:{}),contentType:quality?'image/webp':'image/jpeg',watermarked:false};
  await storage(env,bytes.byteLength);await assertLease();await bucket.put(asset.key,bytes,{httpMetadata:{contentType:asset.contentType}});
  const verify=await bucket.get(asset.key);if(!verify||await sha256(await verify.arrayBuffer())!==asset.sha256)throw Error('R2 verification failed');assets[slot]=asset;
 }
 const current=(await api('/api/v2/image/'+item.id.slice(2),{_filter:'ImageKey,ArchivedMD5,Serial,LastUpdated'})).Response.Image;
 if(current.ArchivedMD5!==checksum||current.Serial!==serial)throw Error('Source changed during preparation');
 await assertLease();const pointer={imageId:item.id,source,active:{checksum,serial,profile:IMAGE_PROFILE,assets},galleries:item.galleries,updatedAt:new Date().toISOString()};
 if(!currentImageReady(pointer))throw Error('Incomplete generation');
 await bucket.put(preparedKey,JSON.stringify({state:'prepared',baseRevision:revision(previous),pointer,verifiedAt:new Date().toISOString()}),{httpMetadata:{contentType:'application/json'}});
 return promote(pointer,transformations);
}
