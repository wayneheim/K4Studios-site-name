// Explicit local maintenance command; not a runtime job or gallery migration.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import sharp from 'sharp';
import {DatabaseSync} from 'node:sqlite';

const root=process.cwd(),manifestPath=path.join(root,'src/data/jumpbarThumbnails.generated.json');
const output=path.join(root,'public/jumpbar');
const profile={width:224,height:256,quality:60,objectPosition:'center 15%'};
const refresh=process.argv.includes('--refresh');
const builders=[
 ['Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/dock/buildWildWestAllPageDock.ts','buildWildWestAllPageDock'],
 ...['Cowboy-Wall-Art','Cowboy-Art-Prints','Western-Art-Prints','Western-Artwork','Western-Photography-Prints','Western-Wall-Art','Western-Photography-Art'].map(folder=>[folder+'/build'+folder.replaceAll('-','')+'Dock.ts','build'+folder.replaceAll('-','')+'Dock']),
];
const contents=builders.map(([file,name],i)=>`import {${name} as dock${i}} from './src/data/${file}';`).join('\n')+`
import {commercialIntentPages} from './src/data/doorway/commercialIntentPages.ts';
import {familyDoorwayPages} from './src/data/doorway/familyDoorwayPages.ts';
import {westernFineArtPage} from './src/data/doorway/western-fine-art.ts';
export default [${builders.map((_,i)=>`dock${i}(${i===0?"{currentKey:'western-narrative-color'}":''})`).join(',')},...Object.values(commercialIntentPages),...Object.values(familyDoorwayPages),westernFineArtPage];`;
const modelPath=path.join(root,'tmp/jumpbar-navigation-data.ts');
fs.mkdirSync(path.dirname(modelPath),{recursive:true});
// Resolve Vite's eager gallery globs exactly as the site does.
fs.writeFileSync(modelPath,contents.replaceAll("'./src/", "'../src/"));
const server=await createServer({configFile:false,root,resolve:{alias:{'@':path.join(root,'src')}},server:{middlewareMode:true,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},logLevel:'error'});
let models;
try { models=(await server.ssrLoadModule('/tmp/jumpbar-navigation-data.ts')).default; }
finally { await server.close(); }
const previous=fs.existsSync(manifestPath)?JSON.parse(fs.readFileSync(manifestPath,'utf8')):{images:{}};
const sources=new Map();
const destinations={};
for(const model of models)for(const item of model.sectionDockItems||[]){
 if(!item.thumb)continue;
 const url=new URL(item.thumb,'https://www.k4studios.com');
 let id=url.pathname.match(/\/(i-[A-Za-z0-9]+)(?:\/|$)/)?.[1];
 const destination=new URL(item.href,'https://www.k4studios.com').pathname.replace(/\/all\/?$/,'').replace(/\/$/,'').toLowerCase();
 if(/\/landscapes\/by-location\/(international|midwest|northeast|south)\/gallery$/.test(destination)||/\/facing-history\/wwii\/(portraits|machines)\/(color|black-white)$/.test(destination)){
  id=previous.destinations?.[destination]||destinations[destination]||id;
  assert.ok(id,'Fixed landscape navigation image is required');
  destinations[destination]=id;
 }
 assert.ok(id||url.pathname.startsWith('/images/'),'Unsupported jumpbar source');
 sources.set(id||url.pathname,{id,path:url.pathname});
}
const images={},conversions=new Map();
const dbPath=path.join(root,'tmp/image-migration/registry.sqlite');
if(fs.existsSync(dbPath)){
 const db=new DatabaseSync(dbPath,{readOnly:true});
 for(const row of db.prepare("SELECT image_id,path FROM migration_conversions WHERE slot='m' ORDER BY rowid").all())if(fs.existsSync(row.path))conversions.set(row.image_id,row.path);
 db.close();
}
fs.mkdirSync(output,{recursive:true});
let downloads=0,generated=0;
for(const [key,source] of sources){
 const existing=previous.images[key];
 if(!refresh&&JSON.stringify(previous.profile)===JSON.stringify(profile)&&existing&&fs.existsSync(path.join(root,'public',existing.url))){images[key]=existing;continue;}
 let input;
 if(source.id&&conversions.has(source.id))input=fs.readFileSync(conversions.get(source.id));
 else if(source.id){
  const response=await fetch('https://k4-image-preview.wayneheim.workers.dev/img/'+source.id+'/m.jpg',{signal:AbortSignal.timeout(45000)});
  assert.equal(response.status,200,'Thumbnail source unavailable: '+source.id);
  assert.match(response.headers.get('content-type')||'',/^image\//);
  input=Buffer.from(await response.arrayBuffer());downloads++;
 }else input=fs.readFileSync(path.join(root,'public',source.path));
 const oriented=await sharp(input).rotate().toBuffer();
 const meta=await sharp(oriented).metadata();
 const scale=Math.max(profile.width/meta.width,profile.height/meta.height);
 const width=Math.max(profile.width,Math.ceil(meta.width*scale)),height=Math.max(profile.height,Math.ceil(meta.height*scale));
 const bytes=await sharp(oriented).resize(width,height).extract({left:Math.floor((width-profile.width)*.5),top:Math.floor((height-profile.height)*.15),width:profile.width,height:profile.height}).webp({quality:profile.quality,effort:5}).toBuffer();
 const hash=crypto.createHash('sha256').update(bytes).digest('hex');
 const basename=source.id||path.basename(source.path,path.extname(source.path));
 const url='/jumpbar/'+basename+'-'+hash.slice(0,12)+'.webp';
 fs.writeFileSync(path.join(root,'public',url),bytes);
 images[key]={url,bytes:bytes.length,width:profile.width,height:profile.height,sha256:hash};generated++;
 console.log('Generated jumpbar thumbnail: '+key+' ('+bytes.length+' bytes)');
}
const manifest={version:1,profile,destinations,images};
fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({icons:sources.size,generated,downloads,totalBytes:Object.values(images).reduce((n,i)=>n+i.bytes,0),cloudflareTransforms:0,netlifyFunctionInvocations:0}));
