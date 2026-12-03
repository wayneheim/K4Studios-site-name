const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {parseGalleryData,PHOTO_ROOT}=require('./photo-shoot-26-api.cjs');
const {parseTracking,graduationDate}=require('./gallery-graduation.cjs');
const {createLocalOwnerApi,fetchImageUrls,validatedImageUrl}=require('./smugmug-image-urls.cjs');
const REGISTRY='src/data/Other/Expeditions/registry.json';
const SNAPSHOTS='src/data/Other/Expeditions/gallerySnapshots.generated.json';
const LISTS='src/data/Other/Expeditions/graduationLists.generated.js';
const PAGES='netlify/edge-functions/_shared/expeditionStaticPages.generated.js';
const MANIFEST='public/imageIdMap.json';
const posix=value=>value.replaceAll('\\','/');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const json=value=>JSON.stringify(value,null,2)+'\n';
class ConversionError extends Error {constructor(message,status=400){super(message);this.status=status;}}
function relativePath(value){
  const rel=posix(String(value||'')).replace(/^\//,'');
  if(!rel||path.isAbsolute(rel)||/^[A-Za-z]:/.test(rel)||rel.includes('\0')||rel.split('/').includes('..'))throw new ConversionError('Invalid dataset path.');
  return rel;
}
function checked(root,relative){
  const rel=relativePath(relative),filename=path.resolve(root,rel);
  let ancestor=filename;
  while(!fs.existsSync(ancestor))ancestor=path.dirname(ancestor);
  const realRelative=path.relative(fs.realpathSync(root),fs.realpathSync(ancestor));
  if(realRelative.startsWith('..')||path.isAbsolute(realRelative))throw new ConversionError('File links must stay inside the project.');
  return filename;
}
function walk(root,relative,suffix){
  const directory=checked(root,relative),files=[];
  for(const item of fs.readdirSync(directory,{withFileTypes:true})){
    const rel=relative+'/'+item.name;
    if(item.isSymbolicLink())continue;
    if(item.isDirectory())files.push(...walk(root,rel,suffix));
    else if(item.isFile()&&item.name.endsWith(suffix))files.push(rel);
  }
  return files.sort();
}
function readJson(root,relative){
  try{return JSON.parse(fs.readFileSync(checked(root,relative),'utf8'));}
  catch(error){if(error instanceof ConversionError)throw error;throw new ConversionError('Could not read '+relative+'. No files were changed.',409);}
}
function registryData(root){
  const registry=readJson(root,REGISTRY);
  if(!Array.isArray(registry)||registry.some(item=>!item.slug||!item.sourceDataset||!item.graduationHref))throw new ConversionError('The Expedition registry is invalid.',409);
  return registry;
}
function scrape(root,input){
  const relative=relativePath(input);
  if(!relative.startsWith(PHOTO_ROOT+'/')||!relative.endsWith('.mjs'))throw new ConversionError('Choose a master scrape under Other/Photo-Shoots.');
  const filename=checked(root,relative),contents=fs.readFileSync(filename,'utf8');
  const records=parseGalleryData(contents).filter(item=>item.id.toLowerCase()!=='i-k4studios');
  if(!records.length)throw new ConversionError('The selected scrape contains no images.');
  if(records.some(item=>!/^i-[A-Za-z0-9]+$/.test(item.id))||new Set(records.map(item=>item.id.toLowerCase())).size!==records.length)throw new ConversionError('The scrape contains invalid or duplicate image IDs.');
  return {relative,contents,records};
}
function galleryURL(value){
  let url;try{url=new URL(String(value||''));}catch{throw new ConversionError('Enter the source SmugMug gallery URL.');}
  if(url.protocol!=='https:'||url.hostname!=='wayne-heim.smugmug.com'||url.username||url.password||url.search||url.hash||/\/i-[A-Za-z0-9]+(?:\/|$)/.test(url.pathname)||url.pathname==='/'||url.pathname.includes('//'))
    throw new ConversionError('Use a Wayne Heim SmugMug gallery URL, without an image ID or query string.');
  return url.href.replace(/\/+$/,'');
}
function inferredGallery(records){
  for(const image of records)for(const field of ['srcM','srcL','srcS','srcXL','src']){
    try{const url=new URL(image[field]);if(!url.hostname.endsWith('.smugmug.com'))continue;
      const before=url.pathname.split(/\/i-[A-Za-z0-9]+\//)[0];
      if(before.startsWith('/Other/Photo-Shoots/'))return galleryURL('https://wayne-heim.smugmug.com'+before);
    }catch{}
  }
  return '';
}
function suggestions(root,input,now=new Date()){
  const source=scrape(root,input);
  const title=path.basename(source.relative,'.mjs').replace(/[-_]+/g,' ').replace(/\bExpedition\b/gi,'').replace(/\s+/g,' ').trim();
  const year=Number(title.match(/\b(20\d{2})\b/)?.[1]||title.match(/\b(\d{2})$/)?.[1]&&('20'+title.match(/\b(\d{2})$/)[1])||graduationDate(now).slice(0,4));
  return {sourceDataset:source.relative,title,year,galleryUrl:inferredGallery(source.records),total:source.records.length,
    registered:registryData(root).find(entry=>entry.sourceDataset.toLowerCase()===source.relative.toLowerCase())||null};
}
function landingOptions(root){
  return walk(root,'src/data/Galleries','landingstones.ts').flatMap(file=>{
    const href='/'+path.posix.dirname(file).replace(/^src\/data\//,'');
    if(!href.startsWith('/Galleries/'))return [];
    const page='src/pages'+href;
    return [page+'.astro',page+'/index.astro'].some(candidate=>fs.existsSync(checked(root,candidate)))
      ? [{href,label:href.slice('/Galleries/'.length).replaceAll('-',' ').replaceAll('/',' / ')}]:[];
  });
}
function sourceSnapshot(records,{title,galleryUrl},savedImages=[]){
  const saved=new Map(savedImages.map(image=>['i-'+image.key,image]));
  const valid=validatedImageUrl;
  return {name:title,webUrl:galleryUrl,total:records.length,prices:[],images:records.map(image=>{
    const previous=saved.get(image.id);
    const thumbnailUrl=[image.srcM,image.srcS,image.srcL,previous?.thumbnailUrl].find(url=>valid(url,image.id));
    const srcL=[image.srcL,previous?.srcL,thumbnailUrl].find(url=>valid(url,image.id));
    if(!thumbnailUrl||!srcL)throw new ConversionError('Image '+image.id+' needs a valid Small, Medium or Large SmugMug URL. Fill missing URLs in EditorPro before converting.');
    return {key:image.id.slice(2),title:image.title||'',thumbnailUrl,srcL,width:Number(image.width||previous?.width)>0?Number(image.width||previous?.width):1,height:Number(image.height||previous?.height)>0?Number(image.height||previous?.height):1,
      webUrl:galleryUrl+'/'+image.id,orderUrl:galleryUrl+'/'+image.id+'/buy',watermarked:false};
  })};
}
function generatedLists(registry){
  const imports=registry.map((entry,index)=>'import list'+index+' from '+JSON.stringify(posix(path.relative(path.dirname(LISTS),entry.sourceDataset.replace(/\.mjs$/,'.graduated.json'))).replace(/^(?!\.)/,'./'))+';');
  return '// Generated from registry.json by the Expedition converter.\n'+imports.join('\n')+'\nexport default {\n'+registry.map((entry,index)=>'  '+JSON.stringify(entry.slug)+': list'+index+',').join('\n')+'\n};\n';
}
function manifestHomes(paths){
  return (Array.isArray(paths)?paths:[paths]).filter(href=>{
    if(typeof href!=='string'||/[\\?#\s]/.test(href)||!/^\/(?:Galleries\/|Other\/K4-Select-Series\/)/.test(href))return false;
    return new URL(href,'https://www.k4studios.com').pathname===href;
  });
}
function createConverter({root=process.cwd(),now=()=>new Date(),io=fs,getApi=createLocalOwnerApi}={}){
  root=path.resolve(root);
  const resolvedURLs=new Map();
  async function displayRecords(records,allowApiFetch){
    const fieldsFor=image=>['srcM','srcL'].filter(field=>!validatedImageUrl(image[field],image.id));
    const missing=records.filter(image=>fieldsFor(image).length);
    if(missing.length&&allowApiFetch!==true){
      const error=new ConversionError('Some images are missing display URLs.',409);
      error.code='MISSING_IMAGE_URLS';error.missingCount=missing.length;throw error;
    }
    let api;const hydrated=[];
    for(const image of records){
      const fields=fieldsFor(image);
      if(!fields.length){hydrated.push(image);continue;}
      const cacheKey=image.id+':'+fields.join(',');
      let result=resolvedURLs.get(cacheKey);
      if(!result||Date.now()-result.at>30*60*1000){
        api ||= await getApi();
        let fetched;try{fetched=await fetchImageUrls(image.id,fields,api);}catch{throw new ConversionError('Could not fetch missing display URLs for '+image.id+'. Check its SmugMug availability or fill its URLs in EditorPro before converting.',502);}
        result={...fetched,at:Date.now()};resolvedURLs.set(cacheKey,result);
      }
      hydrated.push({...image,...result.values});
    }
    return hydrated;
  }
  function options(){
    const registry=registryData(root);
    return {sources:walk(root,PHOTO_ROOT,'.mjs').map(file=>({path:file,label:file.slice(PHOTO_ROOT.length+1),registered:registry.some(entry=>entry.sourceDataset.toLowerCase()===file.toLowerCase())})),
      landings:landingOptions(root),expeditions:registry};
  }
  async function plan(input){
    const source=scrape(root,input.sourceDataset),registry=registryData(root);
    if(registry.some(entry=>entry.sourceDataset.toLowerCase()===source.relative.toLowerCase()))throw new ConversionError('This scrape already has an Expedition listing.',409);
    const title=String(input.title||'').trim(),slug=String(input.slug||'').trim();
    if(!title||title.length>150)throw new ConversionError('Enter an Expedition title of 1–150 characters.');
    if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)||slug.length>100||['index','pages','status','revision','echoes-api-test'].includes(slug))throw new ConversionError('Enter a page address using lowercase letters, numbers and hyphens.');
    if(registry.some(entry=>entry.slug===slug)||fs.existsSync(checked(root,'src/pages/Other/Expeditions/'+slug+'.astro')))throw new ConversionError('That Expedition page address already exists.',409);
    const href=String(input.graduationHref||'');
    if(!landingOptions(root).some(option=>option.href===href))throw new ConversionError('Choose an existing gallery landing page.');
    const galleryUrl=galleryURL(input.galleryUrl);
    if(registry.some(entry=>entry.galleryUrl===galleryUrl))throw new ConversionError('That SmugMug gallery already has an Expedition listing.',409);
    const year=Number(input.year);
    if(!Number.isInteger(year)||year<1900||year>2100)throw new ConversionError('Enter a valid Expedition year.');
    const description=String(input.description||`Photographs from ${title}. Browse the Expedition gallery and available pre-release print options.`).trim();
    if(!description||description.length>1000)throw new ConversionError('Enter a description of up to 1,000 characters.');
    const entry={title,year,slug,description,galleryUrl,status:'Expedition Gallery',sourceDataset:source.relative,graduationHref:href,refreshIntegration:'pending'};
    const manifest=readJson(root,MANIFEST);
    if(!manifest||typeof manifest!=='object'||Array.isArray(manifest)||!Object.keys(manifest).length)throw new ConversionError('The site image manifest is empty or invalid. Rebuild it before scanning.',409);
    const homes=new Map(Object.entries(manifest).map(([id,paths])=>[id.toLowerCase(),manifestHomes(paths)]));
    const trackingFile=source.relative.replace(/\.mjs$/,'.graduated.json');
    const trackingText=fs.existsSync(checked(root,trackingFile))?fs.readFileSync(checked(root,trackingFile),'utf8'):null;
    const tracking=trackingText===null?{}:parseTracking(trackingText);
    const prior=new Set(Object.keys(tracking).map(id=>id.toLowerCase()));
    const today=graduationDate(now()),matched=[],added=[];
    for(const image of source.records){
      const paths=homes.get(image.id.toLowerCase())||[];
      if(paths.length){matched.push({id:image.id,homes:paths});if(!prior.has(image.id.toLowerCase())){tracking[image.id]=today;prior.add(image.id.toLowerCase());added.push(image.id);}}
    }
    const snapshots=readJson(root,SNAPSHOTS);
    if(!snapshots.galleries||typeof snapshots.galleries!=='object')throw new ConversionError('The saved Expedition galleries are invalid.',409);
    const dependencies=[source.relative,MANIFEST,REGISTRY,SNAPSHOTS,trackingFile,LISTS,PAGES];
    const originals=Object.fromEntries(dependencies.map(file=>[file,fs.existsSync(checked(root,file))?fs.readFileSync(checked(root,file),'utf8'):null]));
    originals[source.relative]=source.contents;
    const hydrated=await displayRecords(source.records,input.allowApiFetch);
    const gallery=sourceSnapshot(hydrated,entry),nextRegistry=registry.concat(entry);
    const output={...snapshots,generatedAt:now().toISOString(),galleries:{...snapshots.galleries,[slug]:gallery}};
    const pageCounts=Object.fromEntries(nextRegistry.map(item=>{
      const saved=output.galleries[item.slug];if(!saved||!Array.isArray(saved.images))throw new ConversionError('A registered Expedition has no saved gallery: '+item.slug,409);
      return [item.slug,Math.max(1,Math.ceil(saved.total/24))];
    }));
    const writes={
      [trackingFile]:json(tracking),[LISTS]:generatedLists(nextRegistry),[SNAPSHOTS]:JSON.stringify(output)+'\n',
      [PAGES]:'// Generated public pagination counts; no API credentials.\nexport default '+JSON.stringify(pageCounts)+';\n',
      [REGISTRY]:json(nextRegistry),
    };
    // Exclude generated timestamps so a second preview gets the same token.
    const token=hash(JSON.stringify({entry,originals}));
    return {entry,writes,originals,token,review:{previewToken:token,title,slug,path:'/Other/Expeditions/'+slug,sourceDataset:source.relative,trackingFile,
      total:source.records.length,matched:matched.length,newGraduations:added.length,graduated:source.records.filter(item=>prior.has(item.id.toLowerCase())).length,
      matchedImages:matched,previewImages:gallery.images.slice(0,8).map(image=>({id:'i-'+image.key,src:image.thumbnailUrl})),
      date:today,manifestUpdatedAt:fs.statSync(checked(root,MANIFEST)).mtime.toISOString(),files:Object.keys(writes),refreshIntegration:'pending'}};
  }
  async function create(input){
    const lock=checked(root,REGISTRY+'.conversion.lock');let handle;
    try{handle=io.openSync(lock,'wx');}catch(error){if(error.code==='EEXIST')throw new ConversionError('Another Expedition is being created. Try again after it finishes.',409);throw error;}
    const staged=[],written=[];let graduationLock,graduationHandle;
    try{
      const prepared=await plan(input);
      if(input.previewToken!==prepared.token)throw new ConversionError('The scrape, manifest or Expedition settings changed. Scan again before creating the listing.',409);
      // Use the same per-source lock as ordinary gallery imports.
      graduationLock=checked(root,prepared.review.trackingFile+'.lock');
      try{graduationHandle=io.openSync(graduationLock,'wx');}
      catch(error){if(error.code==='EEXIST')throw new ConversionError('An import is saving this scrape’s graduation dates. Try again after it finishes.',409);throw error;}
      for(const [file,text] of Object.entries(prepared.writes)){
        const filename=checked(root,file),temporary=filename+'.'+crypto.randomUUID()+'.tmp';
        staged.push({file,filename,temporary,text,before:prepared.originals[file]});io.writeFileSync(temporary,text,{encoding:'utf8',flag:'wx'});
      }
      for(const [file,before] of Object.entries(prepared.originals)){
        const filename=checked(root,file),current=fs.existsSync(filename)?fs.readFileSync(filename,'utf8'):null;
        if(current!==before)throw new ConversionError('A source file changed during conversion. Scan again; nothing was overwritten.',409);
      }
      for(const item of staged){io.renameSync(item.temporary,item.filename);written.push(item);}
      return {...prepared.review,created:true,notice:'Listing prepared for the normal site build and publish. Publish the updated commerce worker as well so checkout recognizes the new Expedition print products. Automatic SmugMug refresh integration is pending; newly added photos require another build and publish until it is enabled.'};
    }catch(error){
      let rollbackFailed=false;
      for(const item of written.reverse()){
        try{
          if(fs.readFileSync(item.filename,'utf8')!==item.text)throw new Error('Changed during rollback');
          const original=item.before;
          if(original===null)io.unlinkSync(item.filename);else io.writeFileSync(item.filename,original,'utf8');
        }catch{rollbackFailed=true;}
      }
      if(rollbackFailed)throw new ConversionError('The conversion failed and some files could not be restored. Review the Expedition registry, snapshot and graduation list before retrying.',500);
      throw error;
    }finally{
      for(const item of staged)if(fs.existsSync(item.temporary))io.unlinkSync(item.temporary);
      if(graduationHandle!==undefined){io.closeSync(graduationHandle);io.unlinkSync(graduationLock);}
      io.closeSync(handle);io.unlinkSync(lock);
    }
  }
  return {options,source:input=>suggestions(root,input,now()),preview:async input=>(await plan(input)).review,create};
}
module.exports={createConverter,sourceSnapshot,generatedLists,ConversionError,REGISTRY,SNAPSHOTS,LISTS,PAGES,MANIFEST};
