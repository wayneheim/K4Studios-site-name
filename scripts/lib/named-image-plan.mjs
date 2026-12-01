import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {BATCH_PROFILE} from './wild-west-image-plan.mjs';

export const APPROVED_NAMED_IMAGE_LIMIT=3179;
export function isNamedImageGallery(value){
 const gallery=String(value||'').replace(/^\//,'');
 return gallery.startsWith('Galleries/')||gallery==='Other/K4-Select-Series/Engrained/Engrained-Series';
}
export async function namedImagePlan(root, {approvedBatch = false} = {}){
 const moduleFile=path.join(root,'src/data/galleryMaps/MasterGalleryData.mjs');
 const moduleUrl=pathToFileURL(moduleFile);moduleUrl.searchParams.set('updated',String(fs.statSync(moduleFile).mtimeMs));
 const {galleryDataMap}=await import(moduleUrl.href);
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'public/image-manifest.json'),'utf8'));
 const images=new Map(),galleries=[];
 for(const [key,rows] of Object.entries(galleryDataMap)){
  const gallery=key.replace(/^\//,'');if(!isNamedImageGallery(gallery))continue;
  let count=0;
  for(const row of rows){
   if(!/^i-[A-Za-z0-9]+$/.test(row.id)||!['show','normal'].includes(String(row.visibility??'').trim().toLowerCase()))continue;
   const stored=manifest[row.id];if(!stored)throw Error('Missing mapped display size');
   const item=images.get(row.id)||{id:row.id,galleries:[],sources:{...stored,xl:stored.xl||stored.src||stored.l}};
   if(!item.galleries.includes(gallery))item.galleries.push(gallery);
   images.set(row.id,item);count++;
  }
  if(count)galleries.push({id:gallery,label:gallery.replace(/^Galleries\//,'').replaceAll('/',' / '),images:count});
 }
 if(approvedBatch && images.size>APPROVED_NAMED_IMAGE_LIMIT)throw Error('Gallery scope exceeds the approved 3179-image named collection');
 for(const item of images.values())for(const slot of ['s','m','l','xl']){
  if(!item.sources[slot])continue; // Authenticated size metadata fills missing scraped derivatives.
  const url=new URL(item.sources[slot],'https://photos.smugmug.com');
  if(url.protocol!=='https:'||url.hostname!=='photos.smugmug.com'||!url.pathname.includes('/'+item.id+'/')||/\/O\//.test(url.pathname))throw Error('Invalid display source in plan');
 }
 return{profile:BATCH_PROFILE,scope:'named-collections-and-engrained',galleries,images:[...images.values()],imageCount:images.size,displayFiles:images.size*5,slots:['s','m','l','xl','x2'],conversions:images.size*3,cloudflareTransforms:0};
}
