import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {isPromotionalImage} from '../src/utils/promotionalImages.mjs';
import {choosePromotionalReplacement,refreshPromotionalSource} from './lib/promotional-refresh.mjs';
const {galleryDataMap}=await import(pathToFileURL(path.resolve('src/data/galleryMaps/MasterGalleryData.mjs')));
const records=[];
for(const galleryPath of Object.keys(galleryDataMap).filter(p=>p.startsWith('/Galleries/')||p.startsWith('/Other/K4-Select-Series/'))){
 const file=path.join('src/data',galleryPath+'.mjs');
 if(!fs.existsSync(file))continue;
 const module=await import(pathToFileURL(path.resolve(file)));
 for(const image of module.galleryData||[])records.push({galleryPath,image});
}
const {galleryData:archived}=await import('../src/data/Other/Archive/Archive.mjs');
for(const image of archived)records.push({galleryPath:'/Other/Archive',image});
const history=JSON.parse(fs.readFileSync('src/data/artworkRouteHistory.json'));
// These already-archived samples predate the first route-history snapshot.
const historicPools={'i-mqDfN5z':'/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color','i-89qzJ6S':'/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color','i-wdF6Hw3':'/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color'};
const byId=new Map();for(const row of records){if(!byId.has(row.image.id))byId.set(row.image.id,[]);byId.get(row.image.id).push(row);}
const files=[];
function walk(dir){if(!fs.existsSync(dir))return;for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name).replaceAll('\\','/');if(entry.isDirectory()){if(!/\/(?:admin|Archive|Expeditions|Photo-Shoots|Stories)(?:\/|$)/.test(file))walk(file);}else if(/\.(astro|jsx|ts|mjs|json)$/.test(file)&&!/(?:generated|History|test|spec|verified-baseline|image-refresh)/i.test(file))files.push(file);}}
walk('src/pages');walk('src/components');walk('src/data/cornerstones');walk('src/data/doorway');
for(const entry of fs.readdirSync('src/data',{withFileTypes:true}))if(entry.isDirectory()&&!['Galleries','Other','old-galleries','commerce','galleryMaps','semantic'].includes(entry.name)){
 const file=path.join('src/data',entry.name,'carousel.ts');if(fs.existsSync(file))files.push(file);
}
files.push('src/data/exactMatchWesternPages.ts','src/data/storySlider.ts');
const sources=new Map([...new Set(files)].map(file=>[file,fs.readFileSync(file,'utf8')]));
const used=new Set([...sources.values()].flatMap(text=>text.match(/i-[A-Za-z0-9]+/g)||[]));
const replacements=new Map(),changes=[];
for(const [file,originalSource]of sources){let source=originalSource;
 for(const id of new Set(source.match(/i-[A-Za-z0-9]+/g)||[])){
  if(id==='i-k4studios')continue;
  const rows=byId.get(id)||[];if(rows.some(row=>isPromotionalImage(row.image,row.galleryPath)))continue;
  if(!rows.length&&!history.routesById[id])continue;
  const previous=history.routesById[id]?.find(p=>p.startsWith('/Galleries/'))?.replace(/\/i-[A-Za-z0-9]+$/,'');
  const original=rows.find(row=>row.galleryPath.startsWith('/Galleries/'))||{image:rows[0]?.image||{id},galleryPath:previous||historicPools[id]||rows[0]?.galleryPath||'unknown collection'};let replacement=replacements.get(id);
  if(!replacement){replacement=choosePromotionalReplacement(records,original,used);replacements.set(id,replacement);used.add(replacement.image.id);}
  source=refreshPromotionalSource(source,original,replacement);
  changes.push({file,from:id,to:replacement.image.id,gallery:replacement.galleryPath});
 }
 if(source!==originalSource)fs.writeFileSync(file,source);
}
fs.mkdirSync('.netlify',{recursive:true});fs.writeFileSync('.netlify/promotional-image-refresh.json',JSON.stringify({checkedAt:new Date().toISOString(),filesChecked:sources.size,reselectedImages:replacements.size,changes,policy:'Only invalid fixed promotional selections are refreshed, within their original collection, preferring rating 4+. Valid selections stay unchanged. No gallery/product/edition records are edited.'},null,2)+'\n');
console.log('[promotional-images] '+sources.size+' source files checked; '+replacements.size+' invalid fixed selections refreshed in '+changes.length+' placements.');
