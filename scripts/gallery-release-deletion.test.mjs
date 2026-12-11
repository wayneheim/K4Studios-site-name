import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import io from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {releasedImage,createExpeditionReleaseIndex} from '../src/utils/expeditionRelease.mjs';
const require=createRequire(import.meta.url);
const {commitGalleryDeletion,commitGalleryImport}=require('../netlify/lib/gallery-graduation.cjs');
const {parseGalleryData}=require('../netlify/lib/photo-shoot-26-api.cjs');
const repo=path.resolve(import.meta.dirname,'..');
const source='src/data/Other/Photo-Shoots/Test/Expedition.mjs';
const gallery='src/data/Galleries/Test/Color.mjs';
const other='src/data/Galleries/Test/Black-White.mjs';
const archive='src/data/Other/Archive/Archive.mjs';
const tracking=source.replace('.mjs','.graduated.json');
const image={id:'i-deleteTest',title:'Keep original master',src:'public-photo.jpg',visibility:'show',sortOrder:0};
const sibling={id:'i-keepTest',title:'Keep release date',visibility:'show',sortOrder:1};
const code=items=>'export const galleryData = '+JSON.stringify(items,null,2)+';\n';

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'k4-release-delete-'));
  t.after(()=>{assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));assert.ok(path.basename(root).startsWith('k4-release-delete-'));fs.rmSync(root,{recursive:true,force:true});});
  const write=(relative,text)=>{const file=path.join(root,relative);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
  const read=relative=>fs.readFileSync(path.join(root,relative),'utf8');
  write(source,code([image,sibling]));write(gallery,code([image]));write(other,code([]));
  write(tracking,JSON.stringify({[image.id]:'2026-12-01',[sibling.id]:'2026-12-02'},null,2)+'\n');
  const remove=(options={})=>commitGalleryDeletion({root,destination:path.join(root,gallery),before:read(gallery),contents:code([]),deletedIds:[image.id],...options});
  const endpoint=(file,options={})=>{
    const filename=path.join(repo,file),ownRequire=createRequire(filename),module={exports:{}};
    vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module,exports:module.exports,process:{cwd:()=>root,env:{NETLIFY_DEV:'true'}},console:{log(){},warn(){},error(){}},
      require(name){
        if(name==='fs/promises')return options.io||io;
        if(name==='../lib/function-budget.cjs')return {withFunctionBudget:(_,handler)=>handler};
        if(name==='./visualIndex.cjs')return {removeImage:async()=>({success:true})};
        if(name==='./seriesRegistry.cjs')return {handler:async()=>({statusCode:200})};
        return ownRequire(name);
      },
    });
    return options.exports?module.exports:module.exports.handler;
  };
  return {root,write,read,remove,endpoint};
}
const post=body=>({httpMethod:'POST',body:JSON.stringify(body)});

test('deleting the last gallery copy removes only its graduation date and preserves the original Expedition',async t=>{
  const f=fixture(t),master=f.read(source);
  assert.deepEqual((await f.remove()).returnedToExpedition,[image.id]);
  assert.deepEqual(parseGalleryData(f.read(gallery)),[]);
  assert.deepEqual(JSON.parse(f.read(tracking)),{[sibling.id]:'2026-12-02'});
  assert.equal(f.read(source),master);
  const index=createExpeditionReleaseIndex(JSON.parse(f.read(tracking)),'/Galleries/Test');
  assert.equal(releasedImage(index,image.id),null);assert.ok(releasedImage(index,sibling.id));
});

test('gallery deletion preserves prepared ImageKeys for future reuse and does not prune image-import state',async t=>{
  const f=fixture(t),inventory='src/data/image-asset-inventory.json',pending='src/data/image-import-pending.json';
  const trusted=JSON.stringify({version:1,profile:'test-profile',preparedIds:[image.id]});
  const log=JSON.stringify({version:1,entries:[]});
  f.write(inventory,trusted);f.write(pending,log);
  await f.remove();
  assert.equal(f.read(inventory),trusted);assert.equal(f.read(pending),log);
});

test('a copy in another named gallery keeps the original release date, including hidden copies',async t=>{
  for(const visibility of ['show','hidden']){
    const f=fixture(t);f.write(other,code([{...image,visibility}]));const dates=f.read(tracking);
    const result=await f.remove();assert.deepEqual(result.returnedToExpedition,[]);assert.deepEqual(result.keptReleased,[image.id]);assert.equal(f.read(tracking),dates);
  }
});

test('Engrained is a named gallery and a retained Engrained copy keeps the release',async t=>{
  const f=fixture(t);f.write('src/data/Other/K4-Select-Series/Engrained/Engrained-Series.mjs',code([image]));
  const dates=f.read(tracking);await f.remove();assert.equal(f.read(tracking),dates);
});

test('an archived copy keeps the release while stale hidden archive history does not',async t=>{
  for(const visibility of ['show','hidden']){
    const f=fixture(t);f.write(archive,code([{...image,visibility,archivedFrom:gallery}]));
    await f.remove();assert.equal(Object.hasOwn(JSON.parse(f.read(tracking)),image.id),visibility==='show');
  }
});

test('deleting an Archive entry itself never resets graduation',async t=>{
  const f=fixture(t);f.write(archive,code([image]));const dates=f.read(tracking);
  await f.remove({destination:path.join(f.root,archive),before:f.read(archive)});assert.equal(f.read(tracking),dates);
});

test('the Orderer follow-up Archive sync keeps deleted images archived and released',async t=>{
  const f=fixture(t);f.write(archive,code([{...image,archivedFrom:gallery}]));
  f.write('src/data/imageIdMap.json',JSON.stringify({[image.id]:'/Other/Archive'}));
  f.write('netlify/functions/imageIdMap.json','{}');
  const dates=f.read(tracking);await f.remove();
  const response=await f.endpoint('netlify/functions/updateArchive.cjs')(post({action:'syncFromGallery',imageId:'sync',sourceGalleryPath:gallery,hiddenImages:[],preserveIds:[image.id]}));
  assert.equal(response.statusCode,200,response.body);
  assert.equal(parseGalleryData(f.read(archive)).find(item=>item.id===image.id).visibility,'show');
  assert.equal(JSON.parse(f.read('src/data/imageIdMap.json'))[image.id],'/Other/Archive');
  assert.equal(f.read(tracking),dates);
});

test('deleting after a move finds the original release file rather than depending on the first gallery',async t=>{
  const f=fixture(t),move=f.endpoint('netlify/functions/updateGalleryOrder.cjs'),dates=f.read(tracking);
  const response=await move(post({action:'transfer',mode:'move',sourceDatasetPath:gallery,targetDatasetPath:other,itemIds:[image.id]}));
  assert.equal(response.statusCode,200);assert.equal(f.read(tracking),dates);
  await f.remove({destination:path.join(f.root,other),before:f.read(other)});
  assert.equal(Object.hasOwn(JSON.parse(f.read(tracking)),image.id),false);
});

test('copy and Archive moves preserve graduation; ordinary reorder does not infer a Delete',async t=>{
  for(const target of [other,archive]){
    const f=fixture(t);f.write(target,code([]));const dates=f.read(tracking);
    const handler=f.endpoint('netlify/functions/updateGalleryOrder.cjs');
    assert.equal((await handler(post({action:'transfer',mode:target===archive?'move':'copy',sourceDatasetPath:gallery,targetDatasetPath:target,itemIds:[image.id]}))).statusCode,200);
    assert.equal(f.read(tracking),dates);
  }
  const f=fixture(t),dates=f.read(tracking);
  assert.equal((await f.endpoint('netlify/functions/updateGalleryOrder.cjs')(post({datasetPath:gallery,fullArray:[{...image,visibility:'hidden'}]}))).statusCode,200);
  assert.equal(f.read(tracking),dates);
});

test('Orderer/EditorPro full-array Delete explicitly updates release tracking in one server request',async t=>{
  const f=fixture(t);
  const response=await f.endpoint('netlify/functions/updateGalleryOrder.cjs')(post({datasetPath:gallery,fullArray:[],deletedIds:[image.id]}));
  assert.equal(response.statusCode,200);assert.equal(Object.hasOwn(JSON.parse(f.read(tracking)),image.id),false);
});

test('the single-record Removed action uses the same transaction',async t=>{
  const f=fixture(t);
  const response=await f.endpoint('netlify/functions/updateGalleryItem.cjs')(post({datasetPath:gallery,id:image.id,patch:{status:'removed'}}));
  assert.equal(response.statusCode,200);assert.equal(Object.hasOwn(JSON.parse(f.read(tracking)),image.id),false);
});

test('failed release writes restore the gallery and any staged registry without changing the master',async t=>{
  const f=fixture(t),before=f.read(gallery),dates=f.read(tracking),master=f.read(source);
  const registry='src/data/seriesRegistry.json';f.write(registry,'{"keep":true}\n');
  const broken={...io,async rename(from,to){if(to===path.join(f.root,tracking))throw Object.assign(Error('fixture write failure'),{code:'EIO'});return io.rename(from,to);}};
  await assert.rejects(f.remove({io:broken,additionalFiles:[{filename:path.join(f.root,registry),before:f.read(registry),contents:'{"changed":true}\n'}]}),/restored/);
  assert.equal(f.read(gallery),before);assert.equal(f.read(tracking),dates);assert.equal(f.read(source),master);assert.equal(f.read(registry),'{"keep":true}\n');
  assert.equal(fs.existsSync(path.join(f.root,gallery+'.import.lock')),false);assert.equal(fs.existsSync(path.join(f.root,tracking+'.lock')),false);
});

test('malformed release data, a missing source image and a concurrent edit refuse deletion without losing gallery data',async t=>{
  for(const scenario of ['invalid','source','concurrent']){
    const f=fixture(t),before=f.read(gallery);
    if(scenario==='invalid')f.write(tracking,'{"i-deleteTest":"bad-date"}');
    if(scenario==='source')f.write(source,code([sibling]));
    const options=scenario==='concurrent'?{before:code([{...image,title:'stale client'}])}:{};
    await assert.rejects(f.remove(options));assert.equal(f.read(gallery),before);
  }
});

test('reimport after returning to the Expedition records the new release date',async t=>{
  const f=fixture(t);await f.remove();
  await commitGalleryImport({root:f.root,source:path.join(f.root,source),destination:path.join(f.root,gallery),before:f.read(gallery),contents:code([image]),addedIds:[image.id],now:new Date('2026-12-05T18:00:00Z')});
  assert.equal(JSON.parse(f.read(tracking))[image.id],'2026-12-05');assert.equal(JSON.parse(f.read(tracking))[sibling.id],'2026-12-02');
});

test('EditorPro batch deletes commit gallery, registry and graduation together, rolling all back on a release-write failure',async t=>{
  const {saveGalleryEditorBatch}=require('../netlify/lib/gallery-editor-batch.cjs');
  for(const fail of [false,true]){
    const f=fixture(t),registryPath=path.join(f.root,'src/data/seriesRegistry.json');
    const registry={images:{[image.id+':/'+gallery]:image.id},series:{[image.id]:{occurrences:[{imageId:image.id,galleryPath:'/'+gallery}]}}};
    f.write('src/data/seriesRegistry.json',JSON.stringify(registry));
    const beforeGallery=f.read(gallery),beforeDates=f.read(tracking),beforeRegistry=fs.readFileSync(registryPath,'utf8');
    const disk=fail?{...io,async rename(from,to){if(to===path.join(f.root,tracking))throw Object.assign(Error('fixture failure'),{code:'EIO'});return io.rename(from,to);}}:io;
    const {createGalleryItemHandler}=f.endpoint('netlify/functions/updateGalleryItem.cjs',{exports:true});
    const response=await saveGalleryEditorBatch({datasetPath:gallery,edits:[{id:image.id,patch:{status:'removed'}}]}, {
      root:f.root,fs:disk,resolveDatasetAbsolute:filename=>path.join(f.root,filename.replace(/^\//,'')),createGalleryItemHandler,
      createRegistryHandler:memory=>async event=>{
        const request=JSON.parse(event.body);assert.equal(request.action,'removeOccurrence');
        const stored=JSON.parse(await memory.readFile(registryPath,'utf8'));
        delete stored.images[request.imageId+':/'+gallery];delete stored.series[request.imageId];
        await memory.writeFile(registryPath,JSON.stringify(stored));return {statusCode:200,body:'{}'};
      },
    });
    assert.equal(response.statusCode,fail?500:200,response.body);
    if(fail){assert.equal(f.read(gallery),beforeGallery);assert.equal(f.read(tracking),beforeDates);assert.equal(fs.readFileSync(registryPath,'utf8'),beforeRegistry);}
    else{assert.deepEqual(parseGalleryData(f.read(gallery)),[]);assert.equal(Object.hasOwn(JSON.parse(f.read(tracking)),image.id),false);assert.deepEqual(JSON.parse(fs.readFileSync(registryPath,'utf8')).images,{});}
  }
});
