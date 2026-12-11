// Reuses the existing publisher lease, owner API and guarded preparation code.
// Loaded only after a physical inventory has identified a real gap.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import {prepareCloudImage} from '../../cloudflare-worker/src/images/cloud/generation.js';
import {acquireCloudLocalPublisher} from './image-cloud-local-publisher.mjs';
import {imageStorageGuard} from './image-storage-guard.mjs';
import {createOwnerApi} from '../../cloudflare-worker/src/images/cloud/smugmug.js';
import {isNamedImageGallery} from './named-image-plan.mjs';

export async function healLocalImage({root,client,item}) {
  if(!item?.galleries?.length||!item.galleries.every(isNamedImageGallery))throw Error('Image is outside permanent collection preparation; Expeditions remain on SmugMug');
  const lockFile=path.join(root,'tmp/image-migration/batch.lock');
  // Share the local batch lock and cloud publisher lease with Image Manager.
  // No competing publisher can invalidate the read/compare/write promotion.
  await fs.mkdir(path.dirname(lockFile),{recursive:true});
  const lock=await fs.open(lockFile,'wx');let publisher;
  try {
    await lock.writeFile(JSON.stringify({pid:process.pid,kind:'build-reconciliation',imageId:item.id}));
    publisher=await acquireCloudLocalPublisher(root);
    const remote=client.objects('k4-images');
    const managementKey=key=>'r2/buckets/k4-images/objects/'+key.split('/').map(encodeURIComponent).join('/');
    const getBytes=async key=>{
      if(!key.startsWith('manager/native/'))return remote.get(key);
      const response=await client.request(managementKey(key));return response.status===404?null:Buffer.from(await response.arrayBuffer());
    };
    const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
    const bucket={
      async get(key){
        const bytes=await getBytes(key);if(!bytes)return null;
        return {etag:digest(bytes),size:bytes.length,body:new Response(bytes).body,
          json:async()=>JSON.parse(bytes),arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
      },
      async put(key,value,options={}){
        await publisher.assert();
        if(options.onlyIf){
          const current=await getBytes(key),etag=current?digest(current):null;
          if(options.onlyIf.etagMatches&&options.onlyIf.etagMatches!==etag||options.onlyIf.etagDoesNotMatch==='*'&&current)return null;
        }
        const bytes=typeof value==='string'?Buffer.from(value):Buffer.from(value);
        if(key.startsWith('manager/native/'))await client.request(managementKey(key),{method:'PUT',headers:{'Content-Type':'application/json'},body:bytes});
        else await remote.put(key,bytes,options.httpMetadata?.contentType||'application/json');return {etag:digest(bytes)};
      }
    };
    let conversions=0,smugMugRetrievals=0;
    const images={
      async info(stream){return sharp(Buffer.from(await new Response(stream).arrayBuffer())).metadata();},
      input(stream){return {async output(options){conversions++;const bytes=await sharp(Buffer.from(await new Response(stream).arrayBuffer())).webp({quality:options.quality,effort:4}).toBuffer();return {response:()=>new Response(bytes,{headers:{'Content-Type':'image/webp'}})};}};}
    };
    const guard=imageStorageGuard((await client.json('r2/metrics')).result);
    const ownerNames=['SMUGMUG_API_KEY','SMUGMUG_API_SECRET','SMUGMUG_ACCESS_TOKEN','SMUGMUG_ACCESS_TOKEN_SECRET'];
    const owner=ownerNames.every(name=>process.env[name])?createOwnerApi(process.env):async(uri,query)=>(await(await import('../inspect-smugmug-owner.mjs')).api(uri,true,query)).body;
    const sizes=Object.fromEntries(['s','m','l','xl'].map(size=>[size,String(item.sources[size]||'').match(/\/(S|M|L|XL)\//)?.[1]||size.toUpperCase()]));
    const result=await prepareCloudImage({IMAGE_REGISTRY:bucket,IMAGES:images},{...item,sizes},'acquire',null,{
      api:async(uri,query)=>{smugMugRetrievals++;return owner(uri,query);},
      fetcher:async(...args)=>{smugMugRetrievals++;return fetch(...args);},
      reserve:async()=>({allowed:true}),storage:async(_env,bytes)=>guard.reserve(bytes+16384),assertLease:()=>publisher.assert(),
      publish:async(_env,pointer)=>{
        // Verify/promote stable aliases and purge them before committing the
        // new source pointer, matching the online replacement transaction.
        const result=await publisher.project(pointer);if(result.enabled!==true)throw Error('Native image publisher is not configured');
        return result;
      }
    });
    await publisher.sync([item.id]);return {...result,conversions,smugMugRetrievals,cloudflareTransforms:0};
  } finally {try{await publisher?.release();}finally{await lock.close();await fs.unlink(lockFile);}}
}
