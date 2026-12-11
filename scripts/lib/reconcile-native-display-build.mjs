import crypto from 'node:crypto';
import {reconcileImageBuild} from './reconcile-image-build.mjs';
import {listPhysicalObjects} from './image-reconciliation.mjs';
import {publicDisplayKey,NATIVE_DISPLAY_SLOTS} from '../../cloudflare-worker/src/images/public-display.js';
import {currentImageReady} from '../../cloudflare-worker/src/images/acquisition.js';

export async function reconcileNativeDisplayBuild({root,client,images,registry,persist,workerFallback}){
 const bucket='k4-public-display';
 const physical=await listPhysicalObjects(client,bucket,'img/');
 const expected=Object.fromEntries(images.map(image=>{
  const pointer=registry[image.id],revision=pointer?.active?.checksum+':r'+pointer?.active?.serial;
  return [image.id,{active:{assets:Object.fromEntries(NATIVE_DISPLAY_SLOTS.map(size=>{
   const asset=pointer?.active?.assets?.[size];
   return [size,asset?{...asset,key:publicDisplayKey(image.id,size),contentType:'image/webp',publishedRevision:revision}:null];
  }))}}];
 }));
 let publisher;
 try{
  return await reconcileImageBuild({images,objects:physical.objects,registry:expected,slots:NATIVE_DISPLAY_SLOTS,
   registryReady:(_pointer)=>true,
   persist:result=>persist({...result,namespace:'public-s-m-l-webp'}),
   heal:async({imageKey})=>{
    if(!currentImageReady(registry[imageKey]))throw Error('Private generation repair is incomplete');
    if(!publisher){const {acquireCloudLocalPublisher}=await import('./image-cloud-local-publisher.mjs');publisher=await acquireCloudLocalPublisher(root);}
    // Existing authenticated publisher sync projects verified bytes only when
    // its public bucket binding is configured. No SmugMug or conversion here.
    await publisher.sync([imageKey]);
   },
   verify:async({imageKey,size})=>{
    const asset=expected[imageKey]?.active.assets[size];if(!asset)return false;
    const suffix=`r2/buckets/${bucket}/objects/`+asset.key.split('/').map(encodeURIComponent).join('/');
    const response=await client.request(suffix);if(response.status===404)return false;
    const bytes=Buffer.from(await response.arrayBuffer());
    return response.headers.get('Content-Type')==='image/webp'&&bytes.length===asset.bytes&&crypto.createHash('sha256').update(bytes).digest('hex')===asset.sha256;
   },workerFallback
  });
 }finally{await publisher?.release();}
}
