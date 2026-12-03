const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parse } = require('@babel/parser');
const { IMAGE_URL_FIELDS, fetchImageUrls } = require('./smugmug-image-urls.cjs');

const VERSION = '26-api';
const PHOTO_ROOT = 'src/data/Other/Photo-Shoots';
const GHOST_ID = 'i-k4studios';
const BATCH_SIZE = 10;
const TRANSIENT_FILE_ERRORS = new Set(['EPERM','EACCES','EBUSY']);
async function replaceWithRetry(from, to, rename = fs.renameSync) {
  for (let attempt=0;;attempt++) {
    try { rename(from,to); return; }
    catch(error) {
      if(!TRANSIENT_FILE_ERRORS.has(error.code)||attempt>=4)throw error;
      await new Promise(resolve=>setTimeout(resolve,50*2**attempt));
    }
  }
}
const relatedUri = value => typeof value === 'string' ? value : value?.Uri;
const toPosix = value => value.replaceAll('\\', '/');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
class ImportError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function within(parent, target) {
  const relative = path.relative(parent, target);
  return !relative || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function resolvePhotoPath(root, input, file = true) {
  let relative = toPosix(String(input || '')).replace(/^\/(?!\/)/, '');
  if (!relative || relative.includes('\0') || relative.split('/').includes('..') || path.isAbsolute(relative) || /^[A-Za-z]:/.test(relative)) {
    throw new ImportError('Invalid Photo-Shoots path.');
  }
  if (!relative.startsWith(PHOTO_ROOT + '/') && relative !== PHOTO_ROOT) relative = `${PHOTO_ROOT}/${relative}`;
  if (file && !relative.endsWith('.mjs')) relative += '.mjs';
  const base = path.resolve(root, PHOTO_ROOT);
  const absolute = path.resolve(root, relative);
  if (!within(base, absolute) || (file && absolute === base)) throw new ImportError('Choose a destination under Other/Photo-Shoots.');
  let ancestor = absolute;
  while (!fs.existsSync(ancestor)) {
    const parent = path.dirname(ancestor);
    if (parent === ancestor) throw new ImportError('The destination could not be resolved.');
    ancestor = parent;
  }
  if (!within(fs.realpathSync(base), fs.realpathSync(ancestor))) throw new ImportError('Destination links must stay inside Other/Photo-Shoots.');
  return { absolute, relative: toPosix(path.relative(root, absolute)) };
}

// Read only literal data, including the String.raw form produced by EditorPro.
// A file that cannot be parsed must never be treated as an empty database.
function literal(node) {
  if (!node) throw new ImportError('Unsupported empty gallery value.');
  if (['StringLiteral', 'NumericLiteral', 'BooleanLiteral'].includes(node.type)) return node.value;
  if (node.type === 'NullLiteral') return null;
  if (node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'NumericLiteral') return -node.argument.value;
  if (node.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis.map(q => q.value.cooked ?? q.value.raw).join('');
  if (node.type === 'TaggedTemplateExpression' && node.tag.type === 'MemberExpression'
    && node.tag.object?.name === 'String' && node.tag.property?.name === 'raw' && !node.quasi.expressions.length) {
    return node.quasi.quasis.map(q => q.value.raw).join('');
  }
  if (node.type === 'ArrayExpression') return node.elements.map(literal);
  if (node.type === 'ObjectExpression') {
    const result = {};
    for (const property of node.properties) {
      if (property.type !== 'ObjectProperty' || property.computed) throw new ImportError('Unsupported gallery object property.');
      Object.defineProperty(result, property.key.name ?? property.key.value, {value:literal(property.value), enumerable:true, writable:true, configurable:true});
    }
    return result;
  }
  throw new ImportError('Unsupported gallery value; destination unchanged.');
}

function parseGalleryData(source) {
  let ast;
  try { ast = parse(source, {sourceType:'module'}); }
  catch { throw new ImportError('Could not parse the destination galleryData; file unchanged.'); }
  for (const statement of ast.program.body) {
    const declarations = statement.declaration?.declarations || [];
    for (const declaration of declarations) {
      if (declaration.id?.name !== 'galleryData') continue;
      const records = literal(declaration.init);
      if (!Array.isArray(records) || records.some(item => !item || typeof item !== 'object' || !item.id)) {
        throw new ImportError('The destination must export a galleryData array of image records.');
      }
      return records;
    }
  }
  throw new ImportError('Could not find export const galleryData in the destination; file unchanged.');
}

function readDestination(root, outputPath, isNewFile) {
  const destination = resolvePhotoPath(root, outputPath);
  const exists = fs.existsSync(destination.absolute);
  if (isNewFile && exists) throw new ImportError('That file already exists. Select Add to Existing instead.', 409);
  if (!isNewFile && !exists) throw new ImportError('Select an existing .mjs file to append to.', 404);
  const source = exists ? fs.readFileSync(destination.absolute, 'utf8') : '';
  const records = exists ? parseGalleryData(source) : [];
  const ids = records.map(item => item.id);
  if (new Set(ids).size !== ids.length) throw new ImportError('The destination contains duplicate image IDs; fix those before appending.');
  return { ...destination, records, revision: exists ? digest(source) : null, source };
}

function galleryInput(input, nickname) {
  const text = String(input || '').trim();
  if (!text) throw new ImportError('Paste the SmugMug gallery URL to capture.');
  let url;
  try { url = new URL(text, `https://${nickname.toLowerCase()}.smugmug.com/`); }
  catch { throw new ImportError('Enter a valid SmugMug gallery URL.'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port
    || url.hostname.toLowerCase() !== `${nickname.toLowerCase()}.smugmug.com`) {
    throw new ImportError('Choose a gallery from the connected Wayne Heim SmugMug account.');
  }
  const galleryPath = url.pathname.replace(/\/i-[A-Za-z0-9]+(?:\/.*)?$/, '').replace(/\/+$/, '') || '/';
  return {galleryPath, webUrl:`https://${url.hostname}${galleryPath}`};
}

async function resolveGallery(api, input) {
  let nickname = api.ownerNickname;
  if (!nickname) nickname = (await api('/api/v2!authuser')).Response?.User?.NickName;
  if (!nickname) throw new ImportError('The saved owner account could not be identified.', 502);
  const selected = galleryInput(input, nickname);
  const lookup = await api(`/api/v2/user/${encodeURIComponent(nickname)}!urlpathlookup`, {urlpath:selected.galleryPath, _verbosity:1});
  let album = lookup.Response?.Album;
  if (!album) {
    const uri = relatedUri(lookup.Response?.Node?.Uris?.Album);
    if (uri) album = (await api(uri)).Response?.Album;
  }
  if (!album) throw new ImportError('That URL is a folder or page. Open a gallery containing photographs and copy its URL.');
  const imagesUri = relatedUri(album.Uris?.AlbumImages);
  if (!/^\/api\/v2\/album\/[A-Za-z0-9]+!images$/.test(imagesUri || '')) {
    throw new ImportError('SmugMug did not return a valid image-list endpoint for this gallery.', 502);
  }
  const total = Number(album.ImageCount);
  if (!Number.isInteger(total) || total < 0) throw new ImportError('SmugMug did not return a valid image count.', 502);
  return {name:album.Name || 'SmugMug gallery', webUrl:(album.WebUri || selected.webUrl).replace(/\/+$/, ''), imagesUri, total};
}

function ghostRecord(galleries) {
  return {id:GHOST_ID, title:'K4 Studios', description:'', alt:'K4 Studios',
    src:'', srcXL:'', srcL:'', srcM:'', srcS:'', srcX2:'', srcOriginal:'',
    buyLink:'', keywords:[], story:'', notes:'', rating:0, galleries,
    visibility:'ghost', sortOrder:-1};
}

function imageRecord(image, values, galleries, gallery, sortOrder, today) {
  const id = `i-${image.ImageKey}`;
  const keywords = Array.isArray(image.KeywordArray) ? image.KeywordArray
    : Array.isArray(image.Keywords) ? image.Keywords : String(image.Keywords || '').split(';');
  return {id, title:String(image.Title || ''), description:String(image.Caption || ''),
    alt:String(image.Title || image.FileName || ''),
    src:values.srcXL || values.srcL || '', srcXL:values.srcXL || '',
    srcL:values.srcL || '', srcM:values.srcM || '', srcS:values.srcS || '',
    srcX2:values.srcX2 || '', srcOriginal:values.srcOriginal || '',
    buyLink:`${gallery.webUrl}/${id}/A`, keywords:keywords.map(value => String(value).trim()).filter(Boolean),
    story:'', notes:'', rating:0, galleries, visibility:'normal', sortOrder, first_seen:today};
}

function createPhotoShootImporter({root = process.cwd(), getApi, today = () => new Date().toISOString().slice(0,10)} = {}) {
  const sessionRoot = path.join(root, 'tmp', 'photo-shoot-26-api');
  function sessionPath(id) {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id || '')) throw new ImportError('Invalid capture session.');
    return path.join(sessionRoot, id + '.json');
  }
  async function saveSession(state) {
    fs.mkdirSync(sessionRoot,{recursive:true});
    const filename = sessionPath(state.id);
    const temporary = filename + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(state), 'utf8');
    await replaceWithRetry(temporary, filename);
  }
  function loadSession(id) {
    const filename=sessionPath(id);
    let main=null,pending=null;
    if(fs.existsSync(filename))main=JSON.parse(fs.readFileSync(filename,'utf8'));
    if(fs.existsSync(filename+'.tmp')) {
      try {pending=JSON.parse(fs.readFileSync(filename+'.tmp','utf8'));}catch {/* Ignore a truncated write. */}
    }
    const valid=pending?.id===id && pending.version===VERSION && Array.isArray(pending.records)
      && Array.isArray(pending.seen) && pending.next===pending.seen.length+1
      && (!main || (pending.outputPath===main.outputPath && pending.revision===main.revision
        && pending.gallery.imagesUri===main.gallery.imagesUri && pending.next>=main.next
        && (main.status!=='committed'||pending.status==='committed')));
    return valid ? pending : main;
  }
  function locked(id, work) {
    const filename = sessionPath(id);
    if (!fs.existsSync(filename) && !fs.existsSync(filename+'.tmp')) throw new ImportError('Capture session not found. Start the capture again.',404);
    const lock = filename + '.lock';
    let descriptor;
    try { descriptor = fs.openSync(lock,'wx'); }
    catch (error) { if(error.code==='EEXIST') throw new ImportError('This capture is already processing a batch.',409); throw error; }
    return Promise.resolve().then(() => {
      const state=loadSession(id);
      if(!state)throw new ImportError('Capture checkpoint could not be read. Start again.',409);
      return work(state);
    })
      .finally(() => {fs.closeSync(descriptor);fs.unlinkSync(lock);});
  }
  function summary(state) {
    return {sessionId:state.id, version:VERSION, gallery:{name:state.gallery.name, webUrl:state.gallery.webUrl, total:state.gallery.total},
      scanned:state.seen.length, captured:state.records.length, skipped:state.skipped,
      unsupported:state.unsupported, unavailable:state.unavailable, complete:state.next > state.gallery.total};
  }
  function listTree(directory, relative = PHOTO_ROOT) {
    const tree = {folders:[], files:[]};
    for (const entry of fs.readdirSync(directory,{withFileTypes:true})) {
      if (entry.isSymbolicLink()) continue;
      const rel = `${relative}/${entry.name}`;
      if (entry.isDirectory()) tree.folders.push({name:entry.name,path:rel,children:listTree(path.join(directory,entry.name),rel)});
      else if (entry.isFile() && entry.name.endsWith('.mjs')) tree.files.push({name:entry.name,path:rel});
    }
    tree.folders.sort((a,b)=>a.name.localeCompare(b.name));tree.files.sort((a,b)=>a.name.localeCompare(b.name));
    return tree;
  }
  return {
    list() {return {root:PHOTO_ROOT,tree:listTree(path.join(root,PHOTO_ROOT)),scraperVersion:VERSION};},
    read(outputPath) {
      const destination = readDestination(root,outputPath,false);
      const images = destination.records.filter(item=>item.id!==GHOST_ID);
      return {path:destination.relative,count:images.length,existingIds:images.map(item=>item.id)};
    },
    createFolder(folderPath) {
      const folder = resolvePhotoPath(root,folderPath,false);
      fs.mkdirSync(folder.absolute,{recursive:true});return {success:true,path:folder.relative};
    },
    async start({galleryUrl,outputPath,isNewFile}) {
      if(typeof isNewFile!=='boolean') throw new ImportError('Choose New Photo Shoot or Add to Existing.');
      const selected=resolvePhotoPath(root,outputPath);
      // A final write can succeed before its confirmation checkpoint does.
      // Recognize only our exact published content when resuming that case.
      if(fs.existsSync(sessionRoot) && fs.existsSync(selected.absolute)) {
        for(const name of fs.readdirSync(sessionRoot).filter(name=>name.endsWith('.json'))) {
          let state;
          try {state=loadSession(name.slice(0,-5));}catch {continue;}
          if(state?.status==='publishing' && state.outputPath===selected.relative && state.isNewFile===isNewFile
            && state.publishedDigest===digest(fs.readFileSync(selected.absolute,'utf8'))
            && galleryInput(galleryUrl,new URL(state.gallery.webUrl).hostname.split('.')[0]).webUrl===state.gallery.webUrl) {
            return summary(state);
          }
        }
      }
      const destination = readDestination(root,outputPath,isNewFile);
      const gallery = await resolveGallery(await getApi(),galleryUrl);
      if(fs.existsSync(sessionRoot)) {
        const ids=[...new Set(fs.readdirSync(sessionRoot).map(name=>name.match(/^([a-f0-9-]+)\.json(?:\.tmp)?$/)?.[1]).filter(Boolean))];
        const candidates=ids.map(id=>{try{return loadSession(id);}catch{return null;}})
          .filter(state=>['capturing','publishing'].includes(state?.status) && state.outputPath===destination.relative
            && state.isNewFile===isNewFile && state.revision===destination.revision
            && state.gallery.imagesUri===gallery.imagesUri && state.gallery.total===gallery.total)
          .sort((a,b)=>b.next-a.next);
        if(candidates.length)return {...summary(candidates[0]),resumed:true};
      }
      const maxOrder = destination.records.reduce((max,item)=>Math.max(max,Number(item.sortOrder)||0),-1);
      const state = {id:crypto.randomUUID(),version:VERSION,status:'capturing',outputPath:destination.relative,isNewFile,
        revision:destination.revision,gallery,galleries:[toPosix(path.dirname(destination.relative)).replace(/^src\/data\//,'')],
        next:1,seen:[],records:[],existingIds:destination.records.map(item=>item.id),skipped:0,unsupported:0,unavailable:{},maxOrder,today:today()};
      await saveSession(state);return summary(state);
    },
    async next(id) {
      return locked(id,async state=>{
        if(state.status==='committed') return {...summary(state),result:state.result};
        if(state.next > state.gallery.total) return summary(state);
        const api=await getApi();
        const response=await api(state.gallery.imagesUri,{count:BATCH_SIZE,start:state.next,_expand:'ImageSizeDetails',_verbosity:1});
        const images=response.Response?.AlbumImage;
        const pages=response.Response?.Pages;
        if(!Array.isArray(images)||!images.length||Number(pages?.Total)!==state.gallery.total
          || (pages?.Start!=null && Number(pages.Start)!==state.next)
          || state.seen.length+images.length>state.gallery.total) {
          state.status='invalid';await saveSession(state);
          throw new ImportError('The gallery changed or returned an incomplete batch. Destination unchanged; start a fresh capture.',409);
        }
        const existing=new Set(state.existingIds),seen=new Set(state.seen);
        for(const image of images) {
          if(!/^[A-Za-z0-9]+$/.test(image?.ImageKey||''))throw new ImportError('SmugMug returned an image without a valid ID. Destination unchanged.',502);
          const imageId=`i-${image.ImageKey}`;
          if(seen.has(imageId)) {
            state.status='invalid';await saveSession(state);
            throw new ImportError('The gallery order changed during capture. Destination unchanged; start again.',409);
          }
          seen.add(imageId);
        }
        // Three images at a time; collect results in gallery order and wait for
        // every worker before releasing the checkpoint lock, even on failure.
        const results=new Array(images.length);
        let cursor=0;
        const workers=await Promise.allSettled(Array.from({length:Math.min(3,images.length)},async()=>{
          while(cursor<images.length) {
            const index=cursor++,image=images[index],imageId=`i-${image.ImageKey}`;
            if(image.IsVideo || existing.has(imageId))continue;
            const details=response.Expansions?.[relatedUri(image.Uris?.ImageSizeDetails)]?.ImageSizeDetails;
            results[index]=await fetchImageUrls(imageId,Object.keys(IMAGE_URL_FIELDS).filter(field=>field!=='src'),api,{image,details});
          }
        }));
        for(const worker of workers)if(worker.status==='rejected')throw worker.reason;
        for(const [index,image] of images.entries()) {
          if(image.IsVideo){state.unsupported++;continue;}
          if(existing.has(`i-${image.ImageKey}`)){state.skipped++;continue;}
          const urls=results[index];
          if(!urls.values.srcXL && !urls.values.srcL && !urls.values.srcM && !urls.values.srcS) {
            throw new ImportError('No display image URLs were returned for an image. Destination unchanged.',502);
          }
          for(const field of urls.unavailable)state.unavailable[field]=(state.unavailable[field]||0)+1;
          state.records.push(imageRecord(image,urls.values,state.galleries,state.gallery,++state.maxOrder,state.today));
        }
        state.seen=[...seen];state.next+=images.length;await saveSession(state);return summary(state);
      });
    },
    async commit(id) {
      return locked(id,async state=>{
        if(state.status==='committed')return state.result;
        if(state.next<=state.gallery.total || state.seen.length!==state.gallery.total)throw new ImportError('Capture is incomplete; destination unchanged.',409);
        const target=resolvePhotoPath(root,state.outputPath);
        if(state.status==='publishing' && fs.existsSync(target.absolute)
          && digest(fs.readFileSync(target.absolute,'utf8'))===state.publishedDigest) {
          state.status='committed';await saveSession(state);return state.result;
        }
        const destination=readDestination(root,state.outputPath,state.isNewFile);
        if(destination.revision!==state.revision)throw new ImportError('The destination changed during capture. Nothing was overwritten; start again to merge safely.',409);
        const existingCount=destination.records.filter(item=>item.id!==GHOST_ID).length;
        const ghosts=destination.records.filter(item=>item.id===GHOST_ID);
        const realRecords=destination.records.filter(item=>item.id!==GHOST_ID);
        // Preserve the existing ghost exactly, but always keep it at index zero.
        const allRecords=[ghosts[0]||ghostRecord(state.galleries),...realRecords,...state.records];
        let backup=null;
        if(state.records.length) {
          fs.mkdirSync(path.dirname(destination.absolute),{recursive:true});
          if(!state.isNewFile) {
            const backupDir=path.join(root,'local-backups','photo-shoot-26-api');fs.mkdirSync(backupDir,{recursive:true});
            backup=toPosix(path.relative(root,path.join(backupDir,`${path.basename(destination.absolute,'.mjs')}.${state.id}.mjs`)));
            const backupPath=path.join(root,backup);
            if(!fs.existsSync(backupPath))fs.writeFileSync(backupPath,destination.source,{flag:'wx'});
            else if(fs.readFileSync(backupPath,'utf8')!==destination.source)throw new ImportError('The capture backup changed. Destination unchanged.',409);
          }
          const content=`export const galleryData = ${JSON.stringify(allRecords,null,2)};\n`;
          state.status='publishing';state.publishedDigest=digest(content);
          state.result={success:true,version:VERSION,path:state.outputPath,unchanged:false,backup,
            stats:{total:existingCount+state.records.length,existing:existingCount,added:state.records.length,skipped:state.skipped,scanned:state.seen.length,unsupported:state.unsupported},unavailable:state.unavailable};
          await saveSession(state);
          const temporary=path.join(path.dirname(destination.absolute),`.${path.basename(destination.absolute)}.${state.id}.tmp`);
          fs.writeFileSync(temporary,content,{encoding:'utf8',flag:'wx'});
          try {
            if(state.isNewFile){fs.linkSync(temporary,destination.absolute);fs.unlinkSync(temporary);}
            else await replaceWithRetry(temporary,destination.absolute);
          }catch(error){if(fs.existsSync(temporary))fs.unlinkSync(temporary);throw error;}
        }
        state.status='committed';
        state.result={success:true,version:VERSION,path:state.outputPath,unchanged:!state.records.length,backup,
          stats:{total:existingCount+state.records.length,existing:existingCount,added:state.records.length,skipped:state.skipped,scanned:state.seen.length,unsupported:state.unsupported},
          unavailable:state.unavailable};
        await saveSession(state);return state.result;
      });
    },
  };
}

module.exports={VERSION,PHOTO_ROOT,GHOST_ID,BATCH_SIZE,ImportError,replaceWithRetry,resolvePhotoPath,parseGalleryData,galleryInput,ghostRecord,imageRecord,createPhotoShootImporter};
