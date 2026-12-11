const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const imageImports = require('./image-import-state.cjs');

class ImportWriteError extends Error {
  constructor(message, status = 500) {super(message); this.status = status;}
}
const posix = value => value.replaceAll('\\', '/');
const inside = (base, filename) => {
  const relative = path.relative(base, filename);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
};
function graduationDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type,part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function trackingPath(root, source, destination) {
  const from = posix(path.relative(root, source)).toLowerCase();
  const to = posix(path.relative(root, destination)).toLowerCase();
  const main = to.startsWith('src/data/galleries/')
    || to === 'src/data/other/k4-select-series/engrained/engrained-series.mjs';
  return from.startsWith('src/data/other/photo-shoots/') && main
    ? source.replace(/\.mjs$/i,'.graduated.json') : null;
}
function parseTracking(contents) {
  let data;
  try {data=JSON.parse(contents);}catch {throw new ImportWriteError('The source graduation file is invalid JSON. Import was not saved.',409);}
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || Object.entries(data).some(([id,date]) => {
      if (!/^i-[A-Za-z0-9]+$/.test(id) || id.toLowerCase()==='i-k4studios'
        || typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(date))return true;
      const parsed = new Date(date+'T12:00:00Z');
      return Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0,10)!==date;
    }))throw new ImportWriteError('The source graduation file must contain image IDs and first-graduation dates. Import was not saved.',409);
  return data;
}
async function replaceFile(filename, contents, io) {
  const temporary = path.join(path.dirname(filename),`.${path.basename(filename)}.${crypto.randomUUID()}.tmp`);
  try {
    await io.writeFile(temporary,contents,{encoding:'utf8',flag:'wx'});
    for (let attempt=0;;attempt++) {
      try {await io.rename(temporary,filename);break;}
      catch(error) {
        if(!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=4)throw error;
        await new Promise(resolve=>setTimeout(resolve,50*2**attempt));
      }
    }
  } finally {
    try {await io.unlink(temporary);}catch(error) {if(error.code!=='ENOENT')throw error;}
  }
}
async function lockFiles(filenames,io) {
  const held=[];
  try {
    for (const filename of [...new Set(filenames)].sort()) {
      let handle;
      try {handle=await io.open(filename,'wx');}
      catch(error) {
        if(error.code==='EEXIST')throw new ImportWriteError('Another import is saving this gallery or its graduation dates. Try again after it finishes.',409);
        throw error;
      }
      held.push({filename,handle});
    }
  } catch(error) {
    for(const item of held.reverse()){await item.handle.close();await io.unlink(item.filename);}
    throw error;
  }
  return async()=>{for(const item of held.reverse()){await item.handle.close();await io.unlink(item.filename);}};
}

// Publish the append and its first-graduation dates together. The source .mjs
// is read-only; a failed tracking write rolls back only this import's output.
async function commitGalleryImport({root=process.cwd(), source, destination, before, contents, addedIds,
  now=new Date(), io=fs}) {
  root=path.resolve(root);source=path.resolve(source);destination=path.resolve(destination);
  if(!/\.mjs$/i.test(source)||!/\.mjs$/i.test(destination))throw new ImportWriteError('Import datasets must be .mjs files.',400);
  const realRoot=await io.realpath(root);
  if(!inside(realRoot,await io.realpath(source)) || !inside(realRoot,await io.realpath(destination)))
    throw new ImportWriteError('Import datasets must stay inside the project.',400);
  if(source===destination)throw new ImportWriteError('Source and destination are the same gallery.',400);
  const file=trackingPath(root,source,destination);
  if(file) {
    try {
      const stat=await io.lstat(file);
      if(!stat.isFile()||stat.isSymbolicLink())throw new ImportWriteError('The graduation path must be a regular file. Import was not saved.',409);
    } catch(error) {if(error.code!=='ENOENT')throw error;}
  }
  const reviewFile=path.join(root,'src/data/contentClassificationRegistry.json');
  const pendingFile=path.join(root,imageImports.PENDING);
  const logImports=addedIds.length>0&&imageImports.isPreparedGallery(posix(path.relative(root,destination)));
  const release=await lockFiles([destination+'.import.lock',...(file?[file+'.lock']:[]),...(addedIds.length?[reviewFile+'.import.lock']:[]),...(logImports?[pendingFile+'.lock']:[])],io);
  try {
    if(await io.readFile(destination,'utf8')!==before)
      throw new ImportWriteError('The destination changed while importing. Reload it and try again; nothing was overwritten.',409);
    let existing=null,tracking=null,newDates=0;
    if(file) {
      try {existing=await io.readFile(file,'utf8');}catch(error) {if(error.code!=='ENOENT')throw error;}
      tracking=existing===null?{}:parseTracking(existing);
      const date=graduationDate(now);
      for(const id of new Set(addedIds)) {
        if(!/^i-[A-Za-z0-9]+$/.test(id)||id.toLowerCase()==='i-k4studios')
          throw new ImportWriteError('An imported image has an invalid graduation ID. Import was not saved.',400);
        if(!Object.hasOwn(tracking,id)){tracking[id]=date;newDates++;}
      }
    }
    // A stale client may request records that another import already copied.
    // No append means no file rewrite and no invented graduation history.
    if(!addedIds.length)return {graduation:file?{path:posix(path.relative(root,file)),added:0,total:Object.keys(tracking).length}:null};
    let reviewBefore=null,reviews={images:{}},reviewCopied=0;
    try {reviewBefore=await io.readFile(reviewFile,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
    if(reviewBefore!==null){
      try{reviews=JSON.parse(reviewBefore);}catch{throw new ImportWriteError('The content review registry is invalid. Import was not saved.',409);}
      if(!reviews||!reviews.images||typeof reviews.images!=='object'||Array.isArray(reviews.images))throw new ImportWriteError('The content review registry is invalid. Import was not saved.',409);
    }
    const fromPath='/'+posix(path.relative(root,source)),toPath='/'+posix(path.relative(root,destination));
    let pendingBefore=null,pendingAfter;
    if(logImports){
      try{pendingBefore=await io.readFile(pendingFile,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
      const log=await imageImports.readPending(root,io);
      pendingAfter=JSON.stringify(imageImports.appendImports(log,{addedIds,source:fromPath,destination:toPath,now}),null,2)+'\n';
    }
    for(const id of new Set(addedIds)){
      const from=reviews.images[`${id}:${fromPath}`],key=`${id}:${toPath}`;
      if(from&&['oim','scout'].includes(from.classification)&&!Object.hasOwn(reviews.images,key)){
        reviews.images[key]={...from};reviewCopied++;
      }
    }
    const saved=[];
    await replaceFile(destination,contents,io);
    saved.push({filename:destination,before,after:contents});
    try {
      // A successful gallery import must always have a durable build entry.
      // Keep it in the same rollback transaction as graduation/review metadata.
      if(logImports){
        await replaceFile(pendingFile,pendingAfter,io);
        saved.push({filename:pendingFile,before:pendingBefore,after:pendingAfter});
      }
      if(file&&newDates){
        const after=JSON.stringify(tracking,null,2)+'\n';await replaceFile(file,after,io);
        saved.push({filename:file,before:existing,after});
      }
      if(reviewCopied){
        let current=null;try{current=await io.readFile(reviewFile,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
        if(current!==reviewBefore)throw new ImportWriteError('The content review registry changed during import.');
        reviews._meta={...reviews._meta,lastUpdated:now.toISOString()};
        await replaceFile(reviewFile,JSON.stringify(reviews,null,2)+'\n',io);
      }
    } catch(error) {
      let failed=false;
      for(const item of saved.reverse()){
        try{
          if(await io.readFile(item.filename,'utf8')!==item.after)throw new Error('Concurrent edit');
          if(item.before===null)await io.unlink(item.filename);else await replaceFile(item.filename,item.before,io);
        }catch{failed=true;}
      }
      if(failed)throw new ImportWriteError('The import could not finish saving its metadata or restore all files. Check the destination and graduation list before retrying.');
      throw new ImportWriteError('Import metadata could not be saved. The destination was restored; retry the import.');
    }
    return {graduation:file?{path:posix(path.relative(root,file)),added:newDates,total:Object.keys(tracking).length}:null,reviewCopied,imageImports:logImports?addedIds.length:0};
  } finally {await release();}
}

// Only an explicit Delete can undo graduation. Reorder, Move and Archive never
// enter this transaction. The original scrape is retained, so no photo is copied.
async function commitGalleryDeletion({root=process.cwd(), destination, before, contents,
  deletedIds, additionalFiles=[], io=fs}) {
  const {parseGalleryData}=require('./photo-shoot-26-api.cjs');
  root=path.resolve(root);destination=path.resolve(destination);
  const realRoot=await io.realpath(root);
  if(!inside(realRoot,await io.realpath(destination)))throw new ImportWriteError('Delete dataset must stay inside the project.',400);
  const ids=new Set(deletedIds);
  if(!ids.size || [...ids].some(id=>!/^i-[A-Za-z0-9]+$/.test(id)||id.toLowerCase()==='i-k4studios'))
    throw new ImportWriteError('Delete needs valid image IDs.',400);
  const previousIds=new Set(parseGalleryData(before).map(item=>item.id));
  const nextIds=new Set(parseGalleryData(contents).map(item=>item.id));
  if([...ids].some(id=>!previousIds.has(id)||nextIds.has(id))
    || [...previousIds].some(id=>!nextIds.has(id)&&!ids.has(id)))
    throw new ImportWriteError('The deleted image IDs do not match the gallery change. Reload and retry.',409);
  const matches=text=>[...ids].some(id=>text.toLowerCase().includes(id.toLowerCase()));
  async function files(directory,suffix) {
    let entries;try{entries=await io.readdir(directory,{withFileTypes:true});}
    catch(error){if(error.code==='ENOENT')return [];throw error;}
    const result=[];
    for(const entry of entries){
      const filename=path.join(directory,entry.name);
      if(entry.isDirectory())result.push(...await files(filename,suffix));
      else if(entry.isFile()&&entry.name.endsWith(suffix))result.push(filename);
      else if(entry.isSymbolicLink())throw new ImportWriteError('Cannot verify release tracking through a linked dataset.',409);
    }
    return result;
  }
  const relative=posix(path.relative(root,destination)).toLowerCase();
  const named=relative.startsWith('src/data/galleries/')
    || relative==='src/data/other/k4-select-series/engrained/engrained-series.mjs';
  const tracking=[];
  if(named)for(const filename of await files(path.join(root,'src/data/Other/Photo-Shoots'),'.graduated.json')){
    const text=await io.readFile(filename,'utf8');if(!matches(text))continue;
    const data=parseTracking(text);
    if(Object.keys(data).some(id=>[...ids].some(deleted=>deleted.toLowerCase()===id.toLowerCase())))
      tracking.push({filename,before:text,data});
  }
  const changes=[{filename:destination,before,contents},...additionalFiles.map(item=>({...item,filename:path.resolve(item.filename),before:item.before??null}))];
  for(const item of changes)if(!inside(root,item.filename))throw new ImportWriteError('Delete outputs must stay inside the project.',400);
  const release=await lockFiles([...changes.map(item=>item.filename+'.import.lock'),...tracking.map(item=>item.filename+'.lock')],io);
  const read=async filename=>{try{return await io.readFile(filename,'utf8');}catch(error){if(error.code==='ENOENT')return null;throw error;}};
  try {
    for(const item of [...changes,...tracking])if(await read(item.filename)!==item.before)
      throw new ImportWriteError('Gallery or release history changed while deleting. Reload and retry.',409);
    const retained=new Set();
    if(tracking.length){
      // Check live dataset contents, not a potentially stale generated ID map.
      const candidates=await files(path.join(root,'src/data/Galleries'),'.mjs');
      candidates.push(...await files(path.join(root,'src/data/Other/K4-Select-Series/Engrained'),'.mjs'));
      const archive=path.join(root,'src/data/Other/Archive/Archive.mjs');
      if(await read(archive)!==null)candidates.push(archive);
      for(const filename of candidates){
        const text=filename===destination?contents:await io.readFile(filename,'utf8');
        if(!matches(text))continue;
        for(const item of parseGalleryData(text)){
          if(filename===archive&&(item.visibility==='hidden'||item.visibility==='ghost'))continue;
          if([...ids].some(id=>id.toLowerCase()===item.id.toLowerCase()))retained.add(item.id.toLowerCase());
        }
      }
    }
    const returned=new Set();
    for(const item of tracking){
      const data={...item.data};
      const source=item.filename.replace(/\.graduated\.json$/,'.mjs');
      let sourceIds;
      for(const id of Object.keys(data))if(ids.has(id)||[...ids].some(deleted=>deleted.toLowerCase()===id.toLowerCase())){
        if(retained.has(id.toLowerCase()))continue;
        if(!sourceIds){
          const sourceText=await read(source);
          if(sourceText===null)throw new ImportWriteError('The original Expedition dataset is missing. Delete was not saved.',409);
          sourceIds=new Set(parseGalleryData(sourceText).map(image=>image.id.toLowerCase()));
        }
        if(!sourceIds.has(id.toLowerCase()))throw new ImportWriteError('The original Expedition no longer contains this image. Delete was not saved.',409);
        delete data[id];returned.add(id);
      }
      if(JSON.stringify(data)!==JSON.stringify(item.data))changes.push({...item,contents:JSON.stringify(data,null,2)+'\n'});
    }
    const saved=[];
    try {
      for(const item of changes){
        if(item.before===item.contents)continue;
        // Detect edits made while the catalogue was being checked.
        if(await read(item.filename)!==item.before)throw new ImportWriteError('A delete output changed while saving.',409);
        await replaceFile(item.filename,item.contents,io);saved.push(item);
      }
      for(const item of saved)if(await read(item.filename)!==item.contents)throw new Error('Delete read-back failed.');
    }catch(error){
      let failed=false;
      for(const item of saved.reverse())try{
        if(await read(item.filename)!==item.contents)throw new Error('Concurrent edit');
        if(item.before===null)await io.unlink(item.filename);else await replaceFile(item.filename,item.before,io);
      }catch{failed=true;}
      if(failed)throw new ImportWriteError('Delete could not restore every file. Check the gallery and release history before retrying.');
      throw new ImportWriteError('Delete could not save release history. Gallery changes were restored; retry.',error.status||500);
    }
    return {returnedToExpedition:[...returned],keptReleased:[...ids].filter(id=>retained.has(id.toLowerCase()))};
  }finally{await release();}
}

module.exports={commitGalleryImport,commitGalleryDeletion,graduationDate,parseTracking,trackingPath,ImportWriteError};
