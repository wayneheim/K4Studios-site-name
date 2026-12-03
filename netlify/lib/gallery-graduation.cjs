const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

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
  const release=await lockFiles([destination+'.import.lock',...(file?[file+'.lock']:[]),...(addedIds.length?[reviewFile+'.import.lock']:[])],io);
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
    return {graduation:file?{path:posix(path.relative(root,file)),added:newDates,total:Object.keys(tracking).length}:null,reviewCopied};
  } finally {await release();}
}

module.exports={commitGalleryImport,graduationDate,parseTracking,trackingPath,ImportWriteError};
