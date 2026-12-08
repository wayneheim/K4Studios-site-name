import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { parse } from '@babel/parser';
import { transformSync } from 'esbuild';
import { buildGalleryEditPatch, applyGalleryEditPatch } from '../src/utils/galleryEditPatch.mjs';
import { missingGalleryUrlFields, fillMissingGalleryUrls } from '../src/utils/galleryMissingUrls.mjs';

const require = createRequire(import.meta.url);
const { fetchImageUrls } = require('../netlify/lib/smugmug-image-urls.cjs');
const preservation = require('../netlify/lib/gallery-preserved-fields.cjs');
const root = path.resolve(import.meta.dirname, '..');
const dataset = 'src/data/Galleries/Test.mjs';
const url = (size, id = 'i-audit01') => `https://photos.smugmug.com/Test/${id}/0/signature/${size}/photo-${size}.jpg`;
const record = { id: 'i-audit01', title: 'Original title', story: 'Original story',
  src: url('XL'), srcXL: url('XL'), srcL: url('L'), srcM: url('M'), srcS: url('S'),
  srcX2: url('X2'), srcOriginal: url('O'), sortOrder: 0, visibility: 'show',
  keywords: ['original'], notes: 'Original notes', customFutureField: 'keep me' };
const codeFor = records => `export const galleryData = ${JSON.stringify(records, null, 2)};`;
const recordsFrom = text => vm.runInNewContext(text.replace(/export const /g, 'const ') + '\ngalleryData;');

function extracted(file, names, globals = {}) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const ast = parse(source, {sourceType:'module', plugins:['jsx','typescript']});
  const byName = new Map();
  for (const statement of ast.program.body) {
    const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (node?.type === 'FunctionDeclaration') byName.set(node.id.name, node);
    if (node?.type === 'VariableDeclaration') for (const d of node.declarations) if(d.id?.name) byName.set(d.id.name,node);
  }
  const code = names.map(name => { const n=byName.get(name); assert.ok(n,`${file}: ${name}`); return source.slice(n.start,n.end); }).join('\n');
  const context = vm.createContext({...preservation,...globals});
  vm.runInContext(transformSync(code,{loader:'ts',format:'cjs'}).code,context);
  return context;
}

// Every filesystem operation performed by these endpoints is in-memory.
function endpoint(file, initial, options = {}) {
  const files = new Map(Object.entries(initial).map(([name, text]) => [path.resolve(root,name),text]));
  const writes = [];
  const fakeFs = {
    async readFile(filename) { const p=path.resolve(filename); if(!files.has(p)){const e=Error('Missing fixture');e.code='ENOENT';throw e;}return files.get(p); },
    async writeFile(filename,text) {const p=path.resolve(filename);writes.push(p);files.set(p,text);},
    async access(filename) {if(!files.has(path.resolve(filename)))throw Error('Missing fixture');},
    async realpath(filename) {return path.resolve(filename);},
    async lstat(filename) {if(!files.has(path.resolve(filename))){const error=Error('Missing fixture');error.code='ENOENT';throw error;}return {isFile:()=>true,isSymbolicLink:()=>false};},
    async open(filename) {const p=path.resolve(filename);if(files.has(p)){const error=Error('Exists');error.code='EEXIST';throw error;}files.set(p,'lock');return {async close(){}};},
    async rename(from,to) {files.set(path.resolve(to),files.get(path.resolve(from)));files.delete(path.resolve(from));},
    async unlink(filename) {if(!files.delete(path.resolve(filename))){const error=Error('Missing fixture');error.code='ENOENT';throw error;}},
  };
  const module = {exports:{}};
  const ownRequire = createRequire(path.join(root,file));
  const context = vm.createContext({module,exports:module.exports,process:{cwd:()=>root,env:{NETLIFY_DEV:'true'}},
    console:{log(){},warn(){},error(){}},
    require(name) {
      if(name==='fs/promises')return fakeFs;
      if(name==='./visualIndex'||name==='./visualIndex.cjs')return {indexImage:async()=>({success:true}),removeImage:async()=>({success:true})};
      if(name==='../lib/function-budget.cjs')return {withFunctionBudget:(_,handler)=>handler};
      if(name==='../lib/smugmug-image-urls.cjs'&&options.fetcher)return {fetchImageUrls:options.fetcher};
      return ownRequire(name);
    },
  });
  vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context);
  return {files,writes,handler:module.exports.handler,read:name=>files.get(path.resolve(root,name))};
}
const post = body => ({httpMethod:'POST',body:JSON.stringify(body)});

test('Orderer reads current gallery data without writing or caching an imported snapshot', async () => {
  const api = endpoint('netlify/functions/updateGalleryOrder.cjs', {[dataset]: codeFor([record])});
  const first = await api.handler(post({action:'read',datasetPath:dataset}));
  assert.equal(first.statusCode,200);
  assert.equal(JSON.parse(first.body).galleryData[0].customFutureField,'keep me');
  api.files.set(path.resolve(root,dataset),codeFor([{...record,title:'Latest saved title'}]));
  const next = await api.handler(post({action:'read',datasetPath:dataset}));
  assert.equal(JSON.parse(next.body).galleryData[0].title,'Latest saved title');
  assert.equal(api.writes.length,0);
});

test('Orderer read refuses path traversal and malformed datasets without writes', async () => {
  const api = endpoint('netlify/functions/updateGalleryOrder.cjs', {[dataset]:'broken source'});
  assert.equal((await api.handler(post({action:'read',datasetPath:'src/data/Galleries/../private.mjs'}))).statusCode,400);
  assert.equal((await api.handler(post({action:'read',datasetPath:dataset}))).statusCode,500);
  assert.equal(api.writes.length,0);
});

test('each normalizer/export preserves the optional X2 URL without inventing it on old records', () => {
  const entries = [
    ['src/components/GalleryEditorPro.jsx',['escapeForTemplate','buildMjs'],'buildMjs'],
    ['src/components/GalleryOrderer.jsx',['normalizeSmartPunctuation','normalizeItem','buildMjsJson'],'buildMjsJson'],
    ['src/components/ThemeBuilder.jsx',['normalizeGalleryItem','buildMjsJsonFromGallery'],'buildMjsJsonFromGallery'],
    ['netlify/functions/updateGalleryOrder.cjs',['normalizeSmartPunctuation','normalizeItem','buildMjsJson'],'buildMjsJson'],
    ['netlify/functions/importGalleryItems.cjs',['normalizeItem','buildMjsJson'],'buildMjsJson'],
    ['netlify/functions/photoShootScraper.cjs',['buildMjsContent'],'buildMjsContent'],
  ];
  for(const [file,names,fn] of entries) {
    const c=extracted(file,names);
    const old={...record,id:'i-older01'};delete old.srcX2;
    const output=recordsFrom(c[fn]([record,old]));
    assert.equal(output[0].srcX2,record.srcX2,file);
    assert.equal(Object.hasOwn(output[1],'srcX2'),false,file);
    assert.equal(output[0].src,record.src,file);
    assert.equal(output[0].srcXL,record.srcXL,file);
  }
});

test('archive endpoint and maintenance serializers preserve X2', () => {
  for(const [file,names,fn]of [
    ['netlify/functions/updateArchive.cjs',['normalizeSmartPunctuation','normalizeImage'],'normalizeImage'],
    ['scripts/populate-archive.cjs',['normalizeForArchive'],'normalizeForArchive'],
    ['scripts/sync-hidden-to-archive.mjs',['normalizeImage'],'normalizeImage'],
  ]) assert.equal(extracted(file,names)[fn](record,dataset).srcX2,record.srcX2,file);
});

test('whole-file reorder preserves X2 and unknown stored fields omitted by an old client',async()=>{
  const older={...record};delete older.srcX2;delete older.customFutureField;older.sortOrder=1;
  const api=endpoint('netlify/functions/updateGalleryOrder.cjs',{[dataset]:codeFor([record])});
  assert.equal((await api.handler(post({datasetPath:dataset,fullArray:[older]}))).statusCode,200);
  const saved=recordsFrom(api.read(dataset))[0];
  assert.equal(saved.srcX2,record.srcX2);assert.equal(saved.customFutureField,'keep me');
});

for(const mode of ['copy','move']) test(`${mode} retains X2 and unknown fields in source and target`,async()=>{
  const target='src/data/Galleries/Target.mjs';
  const api=endpoint('netlify/functions/updateGalleryOrder.cjs',{[dataset]:codeFor([record]),[target]:codeFor([])});
  const response=await api.handler(post({action:'transfer',mode,sourceDatasetPath:dataset,targetDatasetPath:target,itemIds:[record.id]}));
  assert.equal(response.statusCode,200);
  const saved=recordsFrom(api.read(target))[0];assert.equal(saved.srcX2,record.srcX2);assert.equal(saved.customFutureField,'keep me');
  assert.equal(recordsFrom(api.read(dataset)).length,mode==='move'?0:1);
});

test('dedicated import preserves target fields and source fields omitted by the client',async()=>{
  const target='src/data/Galleries/Target.mjs';
  const existing={...record,id:'i-other01',customFutureField:'target value'};
  const client={...record};delete client.srcX2;delete client.customFutureField;
  const api=endpoint('netlify/functions/importGalleryItems.cjs',{[dataset]:codeFor([record]),[target]:codeFor([existing])});
  const response=await api.handler(post({toDatasetPath:target,fromDatasetPath:dataset,selectedItems:[client]}));
  assert.equal(response.statusCode,200);
  const saved=recordsFrom(api.read(target));assert.equal(saved[0].customFutureField,'target value');
  assert.equal(saved[1].srcX2,record.srcX2);assert.equal(saved[1].customFutureField,'keep me');
});

test('malformed input gallery fails closed instead of writing an empty array',async()=>{
  const api=endpoint('netlify/functions/updateGalleryOrder.cjs',{[dataset]:'broken gallery file'});
  const response=await api.handler(post({datasetPath:dataset,fullArray:[record]}));
  assert.equal(response.statusCode,500);assert.equal(api.writes.length,0);
});

test('ordinary metadata patch does not send stale source URLs or unchanged fields',()=>{
  const patch=buildGalleryEditPatch({...record,title:'New title'},record,new Set(['title']));
  assert.deepEqual(patch,{title:'New title'});
  const old={...record};delete old.srcX2;
  assert.equal(Object.hasOwn(buildGalleryEditPatch(old,record),'srcX2'),false);
  assert.deepEqual(buildGalleryEditPatch(record,record),{});
  const next=applyGalleryEditPatch(record,{notes:'New notes',keywords:['new']});
  assert.deepEqual(buildGalleryEditPatch({...record,collectorNotes:'New notes',tags:['new']},next),{});
});

test('metadata patch keeps a newer persisted title and unrelated source URLs',async()=>{
  const latest={...record,title:'Newer server title'};
  const api=endpoint('netlify/functions/updateGalleryItem.cjs',{[dataset]:codeFor([latest])});
  const patch=buildGalleryEditPatch({...record,keywords:['edited']},record,new Set(['keywords']));
  assert.equal((await api.handler(post({datasetPath:dataset,id:record.id,patch}))).statusCode,200);
  const saved=recordsFrom(api.read(dataset))[0];assert.equal(saved.title,latest.title);assert.equal(saved.srcX2,record.srcX2);
});

test('X2 patch can add, replace and explicitly remove the field; empty patches do not write',async()=>{
  const old={...record};delete old.srcX2;
  const api=endpoint('netlify/functions/updateGalleryItem.cjs',{[dataset]:codeFor([old])});
  for(const srcX2 of [record.srcX2,url('X2')+'?new=1',null]){
    const response=await api.handler(post({datasetPath:dataset,id:record.id,patch:{srcX2}}));
    assert.equal(response.statusCode,200);
    const saved=recordsFrom(api.read(dataset))[0];
    if(srcX2===null)assert.equal(Object.hasOwn(saved,'srcX2'),false);else assert.equal(saved.srcX2,srcX2);
  }
  const before=api.writes.length;
  await api.handler(post({datasetPath:dataset,id:record.id,patch:{}}));assert.equal(api.writes.length,before);
});

test('existing String.raw gallery format supports source URL patching',async()=>{
  const code='export const galleryData = [{ id: String.raw`i-audit01`, title: String.raw`Title`, srcXL: String.raw`'+record.srcXL+'` }];';
  const api=endpoint('netlify/functions/updateGalleryItem.cjs',{[dataset]:code});
  assert.equal((await api.handler(post({datasetPath:dataset,id:record.id,patch:{srcX2:record.srcX2}}))).statusCode,200);
  assert.equal(recordsFrom(api.read(dataset))[0].srcX2,record.srcX2);
});

function sourceApi({missingXL=false,x2Unavailable=false}={}){
  const calls=[];
  const details={ImageSizeSmall:{Url:url('S')},ImageSizeMedium:{Url:url('M')},ImageSizeLarge:{Url:url('L')},ImageSizeOriginal:{Url:url('O')}};
  if(!missingXL)details.ImageSizeXLarge={Url:url('XL')};
  const image={ImageKey:'audit01',Uri:'/api/v2/image/audit01-0',Uris:{ImageSizeDetails:{Uri:'/api/v2/image/audit01-0!sizedetails'}}};
  return {calls,async api(uri){calls.push(uri);
    assert.ok(uri.startsWith('/api/v2/'),'Only API metadata endpoints are requested');
    if(uri.endsWith('!sizex2large')){if(x2Unavailable)throw Error('SmugMug HTTP 404');return {Response:{ImageSizeX2Large:{Url:url('X2')}}};}
    if(uri.endsWith('!sizexlarge'))return {Response:{ImageSizeXLarge:{Url:url('XL')}}};
    return {Response:{Image:image},Expansions:{[image.Uris.ImageSizeDetails.Uri]:{ImageSizeDetails:details}}};
  }};
}

test('one API metadata fetch fills every requested missing URL, with no image download',async()=>{
  const fake=sourceApi({missingXL:true});
  const result=await fetchImageUrls(record.id,missingGalleryUrlFields({id:record.id}),fake.api);
  assert.equal(Object.keys(result.values).length,7);assert.deepEqual(result.unavailable,[]);
  assert.equal(fake.calls.filter(uri=>uri.endsWith('!sizexlarge')).length,1,'generic src and srcXL share the exact returned XL');
  assert.equal(result.values.srcX2,record.srcX2);assert.equal(result.values.srcOriginal,record.srcOriginal);
});

test('unavailable X2 is reported and never manufactured from XL',async()=>{
  const fake=sourceApi({x2Unavailable:true});
  const result=await fetchImageUrls(record.id,['srcX2','srcOriginal'],fake.api);
  assert.deepEqual(result.unavailable,['srcX2']);assert.equal(Object.hasOwn(result.values,'srcX2'),false);
  assert.equal(result.values.srcOriginal,record.srcOriginal);
});

test('fill checks blanks again so an in-flight fetch cannot overwrite a typed value',()=>{
  const live={id:record.id,srcXL:'typed while fetching',srcX2:' ',srcOriginal:''};
  const result=fillMissingGalleryUrls(live,{srcXL:record.srcXL,srcX2:record.srcX2,srcOriginal:record.srcOriginal,title:'ignore'});
  assert.equal(result.record.srcXL,live.srcXL);assert.equal(result.record.srcX2,record.srcX2);
  assert.equal(result.record.title,undefined);assert.equal(result.record.srcOriginal,record.srcOriginal);
  assert.deepEqual(buildGalleryEditPatch(result.record,live,new Set(result.filled)),{srcX2:record.srcX2,srcOriginal:record.srcOriginal});
});

test('Fetch endpoint reads a dataset image and returns multiple URLs without any write',async()=>{
  let called=0;
  const api=endpoint('netlify/functions/updateGalleryItem.cjs',{[dataset]:codeFor([record])},{fetcher:async(id,fields)=>{called++;assert.equal(id,record.id);assert.equal([...fields].join(','),'srcX2,srcOriginal');return {imageId:id,values:{srcX2:record.srcX2,srcOriginal:record.srcOriginal},unavailable:[]};}});
  const response=await api.handler({httpMethod:'GET',queryStringParameters:{datasetPath:dataset,action:'fetchImageUrls',id:record.id,fields:'srcX2,srcOriginal'}});
  assert.equal(response.statusCode,200);assert.equal(called,1);assert.equal(api.writes.length,0);
});

test('public direct-image and Engrained payloads omit captured X2/original URLs',()=>{
  const direct=extracted('src/utils/buildDirectImagePayload.js',['toDirectImage'],{
    getImageDimensions:()=>null,seriesRegistry:{},findSeriesId:()=>null,getConfiguredSeries:()=>[],
    getSharedSelectionForChapter:()=>null,
    getSemanticImageUrl:()=>'/img/i-audit01/m.jpg',
  }).toDirectImage(record,'/Galleries/Test');
  assert.equal(Object.hasOwn(direct,'srcX2'),false);assert.equal(Object.hasOwn(direct,'srcOriginal'),false);
  const engraved=extracted('scripts/generate-engrained-data.mjs',['SMUGMUG_IMAGE_ID','withPublicProxyImages']).withPublicProxyImages(record);
  assert.equal(Object.hasOwn(engraved,'srcX2'),false);assert.equal(Object.hasOwn(engraved,'srcOriginal'),false);
  assert.equal(engraved.src,'/img/i-audit01/l.jpg');
});

test('public Story Show sanitizer removes X2 and keeps the existing display size policy',()=>{
  const c=extracted('src/components/utils/sanitizeStoryShowData.ts',['IMAGE_FIELDS','getPrimaryGalleryPath','sanitizeStoryShowData'],{
    getSemanticImageUrl:(_,__,size)=>`/img/i-audit01/${size}.jpg`,normalizeImageSrc:(_,size)=>`/img/i-audit01/${size}.jpg`,
  });
  const [saved]=c.sanitizeStoryShowData([record]);assert.equal(Object.hasOwn(saved,'srcX2'),false);
  assert.equal(saved.src,'/img/i-audit01/l.jpg');assert.equal(saved.srcXL,'/img/i-audit01/l.jpg');
});

test('public chunk sanitization hides X2 while preserving Expedition thumbnail/lightbox URLs',()=>{
  const c=extracted('astro.config.mjs',['smugMugAssetUrlPattern','sizeMap','sanitizeSmugMugAssetUrls'],{
    SMUGMUG_ASSET_ORIGIN:'https://photos.smugmug.com',expeditionImageIds:new Set([record.id]),
  });
  const chunk=`const photo={srcL:${JSON.stringify(record.srcL)},srcX2:${JSON.stringify(record.srcX2)}};`;
  const output=c.sanitizeSmugMugAssetUrls().renderChunk(chunk).code;
  assert.ok(output.includes(record.srcL));assert.equal(output.includes(record.srcX2),false);
  assert.ok(output.includes('/img/i-audit01/l.jpg'));
});
