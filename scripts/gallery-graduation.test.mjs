import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const graduation=require('../netlify/lib/gallery-graduation.cjs');
const {parseGalleryData}=require('../netlify/lib/photo-shoot-26-api.cjs');
const repository=path.resolve(import.meta.dirname,'..');
const endpointFile=path.join(repository,'netlify/functions/importGalleryItems.cjs');
const source='src/data/Other/Photo-Shoots/Test/Shoot.mjs';
const target='src/data/Galleries/Test/Color.mjs';
const secondTarget='src/data/Galleries/Test/Black-White.mjs';
const ghost={id:'i-k4studios',title:'Custom welcome',visibility:'ghost',sortOrder:-1};
const image=(id,title='Source title')=>({id,title,description:'Description',src:'legacy XL',srcXL:'XL',srcX2:'X2',first_seen:'2020-01-01',visibility:'normal',sortOrder:0,futureField:{keep:true}});
const a=image('i-testA'),b=image('i-testB');
const content=rows=>`export const galleryData = ${JSON.stringify(rows,null,2)};\n`;

function fixture(t,options={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'k4-graduation-'));
  t.after(()=>{assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));assert.ok(path.basename(root).startsWith('k4-graduation-'));fs.rmSync(root,{recursive:true,force:true});});
  const write=(file,text)=>{fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),text);};
  write(source,content([ghost,a,b]));write(target,content([ghost]));write(secondTarget,content([ghost]));
  const tracking=source.replace(/\.mjs$/,'.graduated.json');
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  const io=options.io?options.io(root):fsp;
  const module={exports:{}};
  const ownRequire=createRequire(endpointFile);
  vm.runInNewContext(fs.readFileSync(endpointFile,'utf8'),{
    module,exports:module.exports,process:{cwd:()=>root,env:{NETLIFY_DEV:'true'}},console:{error(){},log(){},warn(){}},
    require(name){
      if(name==='fs/promises')return io;
      if(name==='../lib/function-budget.cjs')return{withFunctionBudget:(_,handler)=>handler};
      if(name==='../lib/gallery-graduation.cjs')return{commitGalleryImport:async args=>{
        if(options.beforeCommit)await options.beforeCommit(root,args);
        return graduation.commitGalleryImport({...args,now:options.now||new Date('2026-12-02T01:30:00Z')});
      }};
      return ownRequire(name);
    },
  });
  const call=async(body={})=>{
    const response=await module.exports.handler({httpMethod:'POST',body:JSON.stringify({fromDatasetPath:source,toDatasetPath:target,selectedItems:[a],...body})});
    let data;try{data=JSON.parse(response.body);}catch{data={error:response.body};}
    return{...response,data};
  };
  return{root,write,read,call,tracking,exists:file=>fs.existsSync(path.join(root,file)),records:file=>parseGalleryData(read(file))};
}

test('a confirmed import creates a sibling ID/date file and preserves the master and existing destination edits',async t=>{
  const f=fixture(t);
  const existing={...image('i-existing','Human edited title'),story:'Human edited story',notes:'Keep notes',sortOrder:17};
  f.write(target,content([ghost,existing]));const master=f.read(source);
  const client={...a,title:'Reviewed import title'};delete client.srcX2;delete client.futureField;
  const result=await f.call({selectedItems:[client]});
  assert.equal(result.statusCode,200);assert.equal(result.data.imported,1);
  assert.deepEqual(JSON.parse(f.read(f.tracking)),{'i-testA':'2026-12-01'});
  assert.equal(f.read(source),master);
  const saved=f.records(target);assert.deepEqual(saved[0],ghost);assert.deepEqual(saved[1],existing);
  assert.equal(saved[2].title,'Reviewed import title');assert.equal(saved[2].srcX2,'X2');
  assert.deepEqual(saved[2].futureField,{keep:true});assert.equal(saved[2].first_seen,'2020-01-01');assert.equal(saved[2].sortOrder,18);
  assert.deepEqual(result.data.galleryData,saved);assert.equal(result.data.graduation.added,1);
  assert.equal(result.data.graduation.path,f.tracking);
});

test('another gallery import keeps the original graduation date and does not rewrite the tracking file',async t=>{
  const f=fixture(t,{now:new Date('2026-12-03T18:00:00Z')});
  const first='{"i-testA":"2025-05-04"}\n';f.write(f.tracking,first);
  assert.equal((await f.call()).statusCode,200);
  const second=await f.call({toDatasetPath:secondTarget});
  assert.equal(second.statusCode,200);assert.equal(second.data.graduation.added,0);
  assert.equal(f.read(f.tracking),first);assert.equal(f.records(secondTarget)[1].id,a.id);
});

test('later source additions are recorded only when imported, alongside earlier dates',async t=>{
  const f=fixture(t);await f.call();const first=f.read(f.tracking);
  const c=image('i-testC');f.write(source,content([ghost,a,b,c]));
  assert.equal(f.read(f.tracking),first,'rescraping alone does not change graduation history');
  const result=await f.call({selectedItems:[b,c]});assert.equal(result.data.imported,2);
  assert.deepEqual(JSON.parse(f.read(f.tracking)),{'i-testA':'2026-12-01','i-testB':'2026-12-01','i-testC':'2026-12-01'});
});

test('duplicates do not create graduation history or overwrite the destination',async t=>{
  const f=fixture(t);f.write(target,content([ghost,{...a,title:'Keep destination title'}]));const initial=f.read(target);
  const result=await f.call({selectedItems:[a,a]});assert.equal(result.statusCode,200);assert.equal(result.data.imported,0);
  assert.equal(f.read(target),initial);assert.equal(f.exists(f.tracking),false);
});

test('duplicate IDs inside one selection are appended and tracked once',async t=>{
  const f=fixture(t);const result=await f.call({selectedItems:[a,a]});
  assert.equal(result.statusCode,200);assert.equal(result.data.imported,1);
  assert.equal(f.records(target).filter(row=>row.id===a.id).length,1);
  assert.equal(Object.keys(JSON.parse(f.read(f.tracking))).length,1);
});

test('malformed graduation data prevents the import without changing either file',async t=>{
  const f=fixture(t);f.write(f.tracking,'{broken');const initial=f.read(target);
  const result=await f.call();assert.equal(result.statusCode,409);
  assert.equal(f.read(target),initial);assert.equal(f.read(f.tracking),'{broken');
  assert.equal(f.exists(target+'.import.lock'),false);assert.equal(f.exists(f.tracking+'.lock'),false);
});

test('a failed destination write creates no graduation entry',async t=>{
  const f=fixture(t,{io:root=>({...fsp,async rename(from,to){if(to===path.join(root,target))throw Object.assign(Error('fixture failure'),{code:'EIO'});return fsp.rename(from,to);}})});
  const initial=f.read(target);const result=await f.call();assert.equal(result.statusCode,500);
  assert.equal(f.read(target),initial);assert.equal(f.exists(f.tracking),false);
});

test('a failed graduation-file write rolls back this import and preserves earlier dates',async t=>{
  const f=fixture(t,{io:()=>({...fsp,async rename(from,to){if(to.endsWith('.graduated.json'))throw Object.assign(Error('fixture failure'),{code:'EIO'});return fsp.rename(from,to);}})});
  f.write(f.tracking,'{"i-old":"2024-01-01"}\n');const initial=f.read(target),previous=f.read(f.tracking);
  const result=await f.call();assert.equal(result.statusCode,500);assert.match(result.data.error,/destination was restored/);
  assert.equal(f.read(target),initial);assert.equal(f.read(f.tracking),previous);
});

test('a destination edit between reading and saving is preserved instead of overwritten',async t=>{
  const latest=content([ghost,image('i-newEdit','Newer edit')]);
  const f=fixture(t,{beforeCommit:async root=>fsp.writeFile(path.join(root,target),latest)});
  const result=await f.call();assert.equal(result.statusCode,409);assert.equal(f.read(target),latest);assert.equal(f.exists(f.tracking),false);
});

test('source-to-source and main-to-main copies do not create scrape graduation files',async t=>{
  const f=fixture(t);const other='src/data/Other/Photo-Shoots/Test/Other.mjs';f.write(other,content([ghost]));
  assert.equal((await f.call({toDatasetPath:other})).statusCode,200);assert.equal(f.exists(f.tracking),false);
  const result=await f.call({fromDatasetPath:other});assert.equal(result.statusCode,200);
  const main=await f.call({fromDatasetPath:target,toDatasetPath:secondTarget});assert.equal(main.statusCode,200);
  assert.equal(f.exists(target.replace(/\.mjs$/,'.graduated.json')),false);
});

test('only IDs belonging to the selected source can be imported or graduated',async t=>{
  const f=fixture(t);const initial=f.read(target);
  const result=await f.call({selectedItems:[image('i-forged')]});assert.equal(result.statusCode,400);
  assert.equal(f.read(target),initial);assert.equal(f.exists(f.tracking),false);
  assert.equal((await f.call({toDatasetPath:source})).statusCode,400);
});

test('graduation dates use Wayne\'s calendar date and validate saved date maps',()=>{
  assert.equal(graduation.graduationDate(new Date('2026-12-02T01:30:00Z')),'2026-12-01');
  assert.equal(graduation.graduationDate(new Date('2026-07-02T03:30:00Z')),'2026-07-01');
  for(const value of ['[]','null','{"i-testA":"2026-02-30"}','{"i-k4studios":"2026-12-01"}'])
    assert.throws(()=>graduation.parseTracking(value),/graduation/);
});

const reviewFile='src/data/contentClassificationRegistry.json';
test('new imports inherit source OIM and Scout reviews, preserve source timestamps and unrelated registry entries',async t=>{
  for(const entry of [{classification:'oim'},{classification:'oim',scout:true},{classification:'scout'}]){
    const f=fixture(t),review={...entry,updatedAt:'2025-02-03T12:00:00Z'};
    const original={_meta:{version:'1.0'},images:{[`${a.id}:/${source}`]:review,'i-unrelated:/src/data/Galleries/Elsewhere.mjs':{classification:'oim'}}};
    f.write(reviewFile,JSON.stringify(original));const master=f.read(source);
    const result=await f.call();assert.equal(result.statusCode,200);
    const saved=JSON.parse(f.read(reviewFile));
    assert.deepEqual(saved.images[`${a.id}:/${target}`],review);
    for(const [key,value]of Object.entries(original.images))assert.deepEqual(saved.images[key],value);
    assert.equal(f.read(source),master);
    assert.equal(JSON.parse(f.read(f.tracking))[a.id],'2026-12-01');
  }
});
test('an existing destination review is preserved, and duplicate imports do not reset it',async t=>{
  const f=fixture(t),destinationReview={classification:'scout',updatedAt:'2024-01-01T00:00:00Z'};
  f.write(reviewFile,JSON.stringify({images:{[`${a.id}:/${source}`]:{classification:'oim'},[`${a.id}:/${target}`]:destinationReview}}));
  assert.equal((await f.call()).statusCode,200);
  assert.deepEqual(JSON.parse(f.read(reviewFile)).images[`${a.id}:/${target}`],destinationReview);
  const before=f.read(reviewFile);assert.equal((await f.call()).data.imported,0);assert.equal(f.read(reviewFile),before);
});
test('a failed review save restores the gallery and removes the uncommitted graduation entry',async t=>{
  const f=fixture(t,{io:()=>({...fsp,async rename(from,to){if(to.endsWith('contentClassificationRegistry.json'))throw Object.assign(Error('fixture failure'),{code:'EIO'});return fsp.rename(from,to);}})});
  f.write(reviewFile,JSON.stringify({images:{[`${a.id}:/${source}`]:{classification:'oim',scout:true}}}));
  const original=f.read(target),reviews=f.read(reviewFile);
  const result=await f.call();assert.equal(result.statusCode,500);
  assert.equal(f.read(target),original);assert.equal(f.read(reviewFile),reviews);assert.equal(f.exists(f.tracking),false);
});

const pendingFile='src/data/image-import-pending.json';
test('curated imports log ImageKeys durably, including reuse in a second gallery; duplicate clicks add no event',async t=>{
  const f=fixture(t);
  assert.equal((await f.call()).data.imageImports,1);
  let pending=JSON.parse(f.read(pendingFile));
  assert.equal(pending.entries.length,1);assert.equal(pending.entries[0].imageId,a.id);
  assert.equal(pending.entries[0].destination,'/'+target);
  const event=pending.entries[0].eventId;
  assert.equal((await f.call()).data.imageImports,0);
  assert.equal(JSON.parse(f.read(pendingFile)).entries.length,1);
  await f.call({toDatasetPath:secondTarget});
  pending=JSON.parse(f.read(pendingFile));assert.equal(pending.entries.length,2);
  assert.notEqual(pending.entries[1].eventId,event);assert.equal(pending.entries[1].imageId,a.id);
});
test('a failed pending-log save rolls back the gallery and never creates graduation dates',async t=>{
  const f=fixture(t,{io:()=>({...fsp,async rename(from,to){if(to.endsWith('image-import-pending.json'))throw Object.assign(Error('fixture failure'),{code:'EIO'});return fsp.rename(from,to);}})});
  const original=f.read(target),result=await f.call();
  assert.equal(result.statusCode,500);assert.equal(f.read(target),original);
  assert.equal(f.exists(f.tracking),false);assert.equal(f.exists(pendingFile),false);
  assert.equal(f.exists(pendingFile+'.lock'),false);
});
test('a later metadata failure also rolls back the pending log without erasing prior imports',async t=>{
  const f=fixture(t,{io:()=>({...fsp,async rename(from,to){if(to.endsWith('.graduated.json'))throw Object.assign(Error('fixture failure'),{code:'EIO'});return fsp.rename(from,to);}})});
  const previous='{"version":1,"entries":[]}\n';f.write(pendingFile,previous);
  const original=f.read(target),result=await f.call();
  assert.equal(result.statusCode,500);assert.equal(f.read(target),original);assert.equal(f.read(pendingFile),previous);
});
test('source-only and Expedition destinations never enter the R2 import log',async t=>{
  const f=fixture(t),other='src/data/Other/Photo-Shoots/Test/Other.mjs',expedition='src/data/Other/Expeditions/Test.mjs';
  f.write(other,content([ghost]));f.write(expedition,content([ghost]));
  assert.equal((await f.call({toDatasetPath:other})).statusCode,200);
  assert.equal((await f.call({toDatasetPath:expedition})).statusCode,200);
  assert.equal(f.exists(pendingFile),false);
});
test('a malformed pending log or another import-state writer prevents an unlogged gallery import',async t=>{
  const f=fixture(t),original=f.read(target);
  f.write(pendingFile,'{broken');assert.equal((await f.call()).statusCode,500);assert.equal(f.read(target),original);
  f.write(pendingFile+'.lock','');assert.equal((await f.call()).statusCode,409);assert.equal(f.read(target),original);
});
