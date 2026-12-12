import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {siteNav} from '../src/data/siteNav.js';
import {themes} from '../src/data/themes/themes.mjs';

const wildWest='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West';
const narrative=wildWest+'/Western-Narratives/Color';
const openingOverrides=new Map([
 [wildWest,{id:'i-trZrk2w',galleryPath:narrative}],
 [wildWest+'/Western-Narratives',{id:'i-HBRmWg4',galleryPath:narrative}],
]);
const visible=image=>image?.id&&image.id!=='i-k4studios'
  &&!['hidden','hide','ghost','non','none',''].includes(String(image.visibility??'show').trim().toLowerCase())
  &&image.hidden!==true&&image.show!==false;
const shuffle=values=>{
  const result=[...values];for(let i=result.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}return result;
};
const collection=source=>source.href.replace(/\/(?:Color|Black-White|Gallery)$/,'').replace(/-(?:Color|Black-White)$/,'');
const normalize=(image,galleryPath)=>({id:image.id,title:image.title||'',alt:image.alt||image.title||'',description:image.description||'',galleryPath,href:galleryPath+'/'+image.id});

export async function generateSectionCarouselPools(root=process.cwd()){
 const sources=new Map(),sections=new Map();
 function walk(nodes){
  const descendants=[];
  for(const node of nodes){
   const nested=walk(node.children||[]);
   if(node.type==='gallery-source'&&node.href?.startsWith('/Galleries/')){sources.set(node.href,node);descendants.push(node.href);}
   if(node.href?.startsWith('/Galleries')&&nested.length)sections.set(node.href,nested);
   descendants.push(...nested);
  }return [...new Set(descendants)];
 }
 walk(siteNav);
 const datasets=new Map();
 for(const href of sources.keys()){
  let file=path.join(root,'src/data',href+'.mjs');
  if(!fs.existsSync(file))file=path.join(root,'src/data',href,path.posix.basename(href)+'.mjs');
  if(!fs.existsSync(file))continue;
  const module=await import(pathToFileURL(file).href);
  if(Array.isArray(module.galleryData))datasets.set(href,module.galleryData.filter(visible));
 }
 const nativeIds=new Set([...datasets].filter(([href])=>href.includes('/Wild-West/Native-Americans/')).flatMap(([,images])=>images.map(i=>i.id)));
 const nativeSlugs=new Set(themes.filter(t=>t.name==='Native Americans').map(t=>t.slug));
 for(const images of datasets.values())for(const image of images)if(Object.keys(image.themes||{}).some(slug=>nativeSlugs.has(slug)))nativeIds.add(image.id);
 const outputDirectory=path.join(root,'public/section-carousel-pools');fs.mkdirSync(outputDirectory,{recursive:true});
 const index={},currentFiles=new Set();let entries=0;
 for(const [sectionPath,hrefs]of sections){
  const galleries=[];
  const openingOverride=openingOverrides.get(sectionPath);
  for(const href of hrefs){
   const images=datasets.get(href);if(!images?.length)continue;
   const native=href.includes('/Wild-West/Native-Americans/');
   // Guest NA frames in Cowboy galleries must not fill the cowboy turn.
   const eligible=sectionPath===wildWest&&!native?images.filter(i=>!nativeIds.has(i.id)):images;
   const high=eligible.filter(i=>Number(i.rating)>=4);
   const sampled=shuffle(high.length?high:eligible).slice(0,32);
   if(openingOverride?.galleryPath===href){
    const pinned=images.find(i=>i.id===openingOverride.id);
    if(!pinned)throw Error('Section carousel override must be public: '+openingOverride.id);
    if(!sampled.some(i=>i.id===pinned.id))sampled.unshift(pinned);
   }
   if(sampled.length)galleries.push({path:href,collection:collection(sources.get(href)),group:native?'native':'cowboy',count:images.length,images:sampled.map(i=>normalize(i,href))});
  }
  if(!galleries.length)continue;
  const data={sectionPath,galleries};
  if(sectionPath===wildWest)data.alternateGroups=true;
  if(openingOverride)data.openingOverride=openingOverride;
  const json=JSON.stringify(data)+'\n';
  const revision=createHash('sha256').update(json).digest('hex').slice(0,12);
  const filename=sectionPath.slice(1).replaceAll('/','__').toLowerCase()+'.'+revision+'.json';
  fs.writeFileSync(path.join(outputDirectory,filename),json);currentFiles.add(filename);
  index[sectionPath.toLowerCase()]='/section-carousel-pools/'+filename;entries+=galleries.length;
 }
 fs.writeFileSync(path.join(root,'src/data/sectionCarouselFiles.generated.json'),JSON.stringify(index,null,2)+'\n');
 // This directory contains only generated section files. Remove obsolete files
 // individually; never traverse or remove directories.
 for(const entry of fs.readdirSync(outputDirectory,{withFileTypes:true})){
  if(entry.isFile()&&/^galleries__[a-z0-9_.-]+\.json$/.test(entry.name)&&!currentFiles.has(entry.name))fs.unlinkSync(path.join(outputDirectory,entry.name));
 }
 console.log(`[section-carousel] ${Object.keys(index).length} physical JSON pools; ${entries} gallery placements`);
 return index;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await generateSectionCarouselPools();
