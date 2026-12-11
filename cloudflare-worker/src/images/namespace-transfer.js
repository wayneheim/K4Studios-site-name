// One-time authenticated management transfer. No public image delivery, source
// acquisition, conversion, D1 access, cron, purge, DNS or website routing here.
import {currentImageReady,isNamedGallery} from './acquisition.js';
import {validImageAsset,IMAGE_PROFILE} from './profiles.js';
import {publicDisplayKey,NATIVE_DISPLAY_SLOTS} from './public-display.js';
import {webpDimensions} from './webp-dimensions.js';
const sha=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
const policy='public, max-age=86400, must-revalidate';
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
async function verifyBytes(object,asset){
 if(!object)throw Error('Derivative absent');
 const bytes=await object.arrayBuffer();
 if(bytes.byteLength!==asset.bytes||await sha(bytes)!==asset.sha256)throw Error('Derivative hash or byte length mismatch');
 const dimensions=webpDimensions(bytes);
 if(dimensions.width!==asset.width||dimensions.height!==asset.height)throw Error('Derivative dimensions mismatch');
 return {bytes,dimensions};
}
export async function namespaceTransfer(request,env,approvedIds){
 if(!env.IMAGE_STAGE_TOKEN||request.headers.get('Authorization')!=='Bearer '+env.IMAGE_STAGE_TOKEN)return json({error:'Unauthorized'},401);
 if(env.PUBLIC_NAMESPACE_COPY_ENABLED!=='true'||!env.PUBLIC_DISPLAY)return json({error:'Transfer disabled'},404);
 const slots=env.PUBLIC_NAMESPACE_COPY_SLOTS?env.PUBLIC_NAMESPACE_COPY_SLOTS.split(','):NATIVE_DISPLAY_SLOTS;
 if(!slots.length||slots.some(size=>!NATIVE_DISPLAY_SLOTS.includes(size)))return json({error:'Invalid fixed transfer scope'},500);
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 const url=new URL(request.url),mode=url.pathname==='/__namespace-copy'?'copy':url.pathname==='/__namespace-verify'?'verify':null;
 if(!mode)return json({error:'Unknown action'},404);
 const raw=await request.text();if(raw.length>4096)return json({error:'Too large'},413);
 let body;try{body=JSON.parse(raw);}catch{return json({error:'Invalid command'},400);}
 if(!Array.isArray(body.images)||body.images.length<1||body.images.length>5)return json({error:'Invalid batch'},400);
 const results=[];
 for(const item of body.images){
  const id=item.imageKey;
  if(!/^i-[A-Za-z0-9]+$/.test(id||'')||!approvedIds.has(id))return json({error:'Image outside fixed approved copy scope'},403);
  const key='registry/'+id+'.json',registryObject=await env.IMAGE_REGISTRY.get(key),pointer=await registryObject?.json();
  if(!currentImageReady(pointer)||pointer.imageId!==id||!pointer.galleries?.some(isNamedGallery)||pointer.galleries.some(g=>/^\/?Other\/Expeditions(?:\/|$)/i.test(g)))return json({error:'Image outside prepared permanent scope',imageKey:id},409);
  if(pointer.active.checksum!==item.checksum||pointer.active.serial!==item.serial)return json({error:'Source revision changed',imageKey:id},409);
  const revision=pointer.active.checksum+':r'+pointer.active.serial;
  for(const size of slots){
   const asset=pointer.active.assets[size],destinationKey=publicDisplayKey(id,size);
   if(!validImageAsset(asset,id,pointer.active.checksum,size,IMAGE_PROFILE)||asset.watermarked!==false||asset.bytes<20||asset.bytes>5*1024*1024)throw Error('Source policy invalid');
   let copied=false;
   if(mode==='copy'){
    const source=await env.IMAGE_REGISTRY.get(asset.key),verified=await verifyBytes(source,asset);
    if(source.httpMetadata?.contentType&&source.httpMetadata.contentType!=='image/webp')throw Error('Source MIME mismatch');
    const existing=await env.PUBLIC_DISPLAY.head(destinationKey);
    if(existing?.size!==asset.bytes||existing.customMetadata?.sha256!==asset.sha256||existing.customMetadata?.revision!==revision||existing.httpMetadata?.contentType!=='image/webp'||existing.httpMetadata?.cacheControl!==policy){
     await env.PUBLIC_DISPLAY.put(destinationKey,verified.bytes,{httpMetadata:{contentType:'image/webp',cacheControl:policy},customMetadata:{sha256:asset.sha256,revision,width:String(asset.width),height:String(asset.height)}});copied=true;
    }
   }
   const object=await env.PUBLIC_DISPLAY.get(destinationKey),verified=await verifyBytes(object,asset);
   if(object.httpMetadata?.contentType!=='image/webp'||object.httpMetadata?.cacheControl!==policy||object.customMetadata?.sha256!==asset.sha256||object.customMetadata?.revision!==revision)throw Error('Destination response metadata mismatch');
   results.push({imageKey:id,size,key:destinationKey,sha256:asset.sha256,bytes:asset.bytes,...verified.dimensions,mime:'image/webp',revision,copied,sourceWatermarkVerified:true});
  }
  const after=await env.IMAGE_REGISTRY.head(key);if(after?.etag!==registryObject.etag)return json({error:'Registry changed during transfer',imageKey:id},409);
 }
 return json({mode,results});
}
