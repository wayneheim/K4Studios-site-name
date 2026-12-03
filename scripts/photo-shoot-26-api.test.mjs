import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createRequestHandler } from '../netlify/functions/photoShootScraperApi.mjs';
import { readCaptureResponse } from '../src/utils/photoShootCaptureResponse.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const {createPhotoShootImporter,parseGalleryData,PHOTO_ROOT,GHOST_ID,BATCH_SIZE,ImportError,galleryInput,replaceWithRetry} = require('../netlify/lib/photo-shoot-26-api.cjs');
const {fetchImageUrls} = require('../netlify/lib/smugmug-image-urls.cjs');
const {createHandler} = require('../netlify/lib/photo-shoot-26-api-handler.cjs');
const sourceUrl='https://wayne-heim.smugmug.com/Other/Photo-Shoots/Test-Gallery';
const imageUrl=(key,size)=>`https://photos.smugmug.com/Other/Photo-Shoots/Test-Gallery/i-${key}/0/signed-${size}/${size}/photo-${size}.jpg`;

function fakeApi(count=7,{noX2=false,failImage=null,duplicate=false,folder=false}={}){
  const images=Array.from({length:count},(_,index)=>({ImageKey:`photo0${index}`,Title:`Photo ${index}`,Caption:`Caption ${index}`,KeywordArray:['keyword phrase','second'],FileName:`photo-${index}.jpg`,Serial:0}));
  const calls=[];
  const api=async(uri,query={})=>{
    calls.push({uri,query});assert.ok(uri.startsWith('/api/v2/'),'No image bytes requested');
    if(uri.endsWith('!urlpathlookup'))return {Response:folder?{Folder:{Name:'Photo Shoots'}}:{Album:{Name:'Test gallery',WebUri:sourceUrl,ImageCount:images.length,Uris:{AlbumImages:{Uri:'/api/v2/album/TEST01!images'}}}}};
    if(uri.endsWith('!images')){
      const batch=images.slice(query.start-1,query.start-1+query.count).map(image=>({...image}));
      if(duplicate&&batch.length>1)batch[1].ImageKey=batch[0].ImageKey;
      return {Response:{AlbumImage:batch,Pages:{Total:images.length,Start:query.start,Count:batch.length}}};
    }
    const match=uri.match(/\/image\/(photo0\d+)(?:-0)?(?:!(\w+))?$/);assert.ok(match,uri);
    const key=match[1];
    if(key===failImage)throw Error('Simulated API failure');
    if(match[2]==='sizex2large'){
      if(noX2)throw Error('SmugMug HTTP 404');
      return {Response:{ImageSizeX2Large:{Url:imageUrl(key,'X2')}}};
    }
    const detailsUri=`/api/v2/image/${key}-0!sizedetails`;
    const names={ImageSizeSmall:'S',ImageSizeMedium:'M',ImageSizeLarge:'L',ImageSizeXLarge:'XL',ImageSizeOriginal:'O'};
    return {Response:{Image:{ImageKey:key,Uri:`/api/v2/image/${key}-0`,Uris:{ImageSizeDetails:{Uri:detailsUri}}}},Expansions:{[detailsUri]:{ImageSizeDetails:Object.fromEntries(Object.entries(names).map(([name,size])=>[name,{Url:imageUrl(key,size)}]))}}};
  };
  api.ownerNickname='Wayne-Heim';
  return {api,calls,images};
}

function fixture(t,count=7,options={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'k4-26-api-'));
  fs.mkdirSync(path.join(root,PHOTO_ROOT),{recursive:true});
  t.after(()=>{
    const absolute=path.resolve(root);
    assert.equal(path.dirname(absolute),path.resolve(os.tmpdir()));
    assert.ok(path.basename(absolute).startsWith('k4-26-api-'));
    fs.rmSync(absolute,{recursive:true,force:true});
  });
  const fake=fakeApi(count,options);
  const importer=createPhotoShootImporter({root,getApi:async()=>fake.api,today:()=> '2026-12-01'});
  const outputPath=PHOTO_ROOT+'/Test/Output.mjs';
  return {root,importer,fake,outputPath,absolute:path.join(root,outputPath)};
}
async function capture(importer,outputPath,isNewFile=true){
  let progress=await importer.start({galleryUrl:sourceUrl,outputPath,isNewFile});
  while(!progress.complete)progress=await importer.next(progress.sessionId);
  return {progress,result:await importer.commit(progress.sessionId)};
}

test('new .mjs uses galleryData and puts exactly one complete ghost record first',async t=>{
  const f=fixture(t);const {result,progress}=await capture(f.importer,f.outputPath);
  const source=fs.readFileSync(f.absolute,'utf8');assert.ok(source.startsWith('export const galleryData = ['));
  const records=parseGalleryData(source);assert.equal(records.length,8);assert.equal(records[0].id,GHOST_ID);
  assert.equal(records[0].visibility,'ghost');assert.equal(records[0].sortOrder,-1);
  assert.equal(records.filter(record=>record.id===GHOST_ID).length,1);
  const expected=['id','title','description','alt','src','srcXL','srcL','srcM','srcS','srcX2','srcOriginal','buyLink','keywords','story','notes','rating','galleries','visibility','sortOrder','first_seen'];
  for(const [index,record] of records.slice(1).entries()){
    assert.deepEqual(Object.keys(record),expected);assert.equal(record.src,record.srcXL);
    assert.equal(record.srcXL,imageUrl(`photo0${index}`,'XL'));assert.equal(record.srcX2,imageUrl(`photo0${index}`,'X2'));
    assert.equal(record.srcOriginal,imageUrl(`photo0${index}`,'O'));assert.equal(record.sortOrder,index);
    assert.equal(record.first_seen,'2026-12-01');assert.equal(record.story,'');assert.equal(record.notes,'');
    assert.equal(record.rating,0);assert.equal(record.visibility,'normal');
    assert.deepEqual(record.galleries,['Other/Photo-Shoots/Test']);assert.equal(record.buyLink,`${sourceUrl}/${record.id}/A`);
  }
  assert.equal(result.stats.added,7);assert.equal(result.stats.total,7);assert.equal(progress.scanned,7);
  assert.equal(f.fake.calls.filter(call=>call.uri.endsWith('!images')).length,Math.ceil(7/BATCH_SIZE));
  assert.deepEqual(await f.importer.commit(progress.sessionId),result,'repeat commit is idempotent');
});

test('append retains the original ghost and all original fields, then adds new records',async t=>{
  const f=fixture(t,3);fs.mkdirSync(path.dirname(f.absolute),{recursive:true});
  const ghost={id:GHOST_ID,title:'Custom welcome',src:'/images/custom-ghost.jpg',visibility:'ghost',sortOrder:-1,notes:'keep this'};
  const existing={id:'i-photo00',title:'Human title',story:'Human story',notes:'Human notes',src:'legacy src',srcXL:'legacy XL',srcX2:'existing X2',srcOriginal:'existing original',themes:{test:3},futureField:{keep:true},sortOrder:42,first_seen:'2020-01-01'};
  const initial=`export const galleryData = ${JSON.stringify([ghost,existing],null,2)};\n`;
  fs.writeFileSync(f.absolute,initial);
  const {result}=await capture(f.importer,f.outputPath,false);const records=parseGalleryData(fs.readFileSync(f.absolute,'utf8'));
  assert.deepEqual(records[0],ghost);assert.deepEqual(records[1],existing);assert.equal(records[2].sortOrder,43);
  assert.equal(records[3].sortOrder,44);assert.equal(result.stats.added,2);assert.equal(result.stats.skipped,1);
  assert.equal(fs.readFileSync(path.join(f.root,result.backup),'utf8'),initial);
  assert.equal(f.fake.calls.some(call=>call.uri.startsWith('/api/v2/image/photo00')),false,'existing IDs do not fetch or overwrite source values');
});

test('append adds a missing ghost at the front without changing the existing image',async t=>{
  const f=fixture(t,2);fs.mkdirSync(path.dirname(f.absolute),{recursive:true});
  const existing={id:'i-photo00',title:'Keep',sortOrder:0};fs.writeFileSync(f.absolute,`export const galleryData = ${JSON.stringify([existing])};`);
  await capture(f.importer,f.outputPath,false);const records=parseGalleryData(fs.readFileSync(f.absolute,'utf8'));
  assert.equal(records[0].id,GHOST_ID);assert.deepEqual(records[1],existing);assert.equal(records[2].id,'i-photo01');
});

test('no new images leaves the original file byte-for-byte unchanged',async t=>{
  const f=fixture(t,1);fs.mkdirSync(path.dirname(f.absolute),{recursive:true});
  const source='export const galleryData = [{ id: String.raw`i-k4studios`, visibility: "ghost", sortOrder: -1 }, { id: String.raw`i-photo00`, title: String.raw`Keep me`, sortOrder: 0 }];\n';
  fs.writeFileSync(f.absolute,source);const {result}=await capture(f.importer,f.outputPath,false);
  assert.equal(result.unchanged,true);assert.equal(result.backup,null);assert.equal(fs.readFileSync(f.absolute,'utf8'),source);
});

test('stopped/incomplete capture cannot publish a file',async t=>{
  const f=fixture(t,BATCH_SIZE+2);const state=await f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true});
  await f.importer.next(state.sessionId);await assert.rejects(()=>f.importer.commit(state.sessionId),/incomplete/);
  assert.equal(fs.existsSync(f.absolute),false);
});

test('failed API batch does not create or partially overwrite a database',async t=>{
  const f=fixture(t,3,{failImage:'photo01'});const state=await f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true});
  await assert.rejects(()=>f.importer.next(state.sessionId),/Simulated API failure/);
  assert.equal(fs.existsSync(f.absolute),false);await assert.rejects(()=>f.importer.commit(state.sessionId),/incomplete/);
});

test('concurrent destination edit is detected and remains intact',async t=>{
  const f=fixture(t,1);fs.mkdirSync(path.dirname(f.absolute),{recursive:true});fs.writeFileSync(f.absolute,'export const galleryData = [];');
  let state=await f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:false});state=await f.importer.next(state.sessionId);
  const edited='export const galleryData = [{"id":"i-latest1","title":"new edit"}];';fs.writeFileSync(f.absolute,edited);
  await assert.rejects(()=>f.importer.commit(state.sessionId),/destination changed/);assert.equal(fs.readFileSync(f.absolute,'utf8'),edited);
});

test('new-file mode never overwrites an existing file, including one created during capture',async t=>{
  const f=fixture(t,1);let state=await f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true});state=await f.importer.next(state.sessionId);
  fs.mkdirSync(path.dirname(f.absolute),{recursive:true});fs.writeFileSync(f.absolute,'keep existing file');
  await assert.rejects(()=>f.importer.commit(state.sessionId),/already exists/);assert.equal(fs.readFileSync(f.absolute,'utf8'),'keep existing file');
});

test('invalid gallery data is not interpreted as an empty destination',async t=>{
  const f=fixture(t);fs.mkdirSync(path.dirname(f.absolute),{recursive:true});fs.writeFileSync(f.absolute,'not a database');
  await assert.rejects(()=>f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:false}),/Could not/);
  assert.equal(f.fake.calls.length,0);assert.equal(fs.readFileSync(f.absolute,'utf8'),'not a database');
});

test('unavailable X2 remains blank and is reported rather than synthesized',async t=>{
  const f=fixture(t,1,{noX2:true});const {result}=await capture(f.importer,f.outputPath);
  const [,record]=parseGalleryData(fs.readFileSync(f.absolute,'utf8'));
  assert.equal(record.srcX2,'');assert.equal(record.src,record.srcXL);assert.equal(result.unavailable.srcX2,1);
});

test('pagination with duplicate images fails instead of silently omitting photographs',async t=>{
  const f=fixture(t,2,{duplicate:true});const state=await f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true});
  await assert.rejects(()=>f.importer.next(state.sessionId),/order changed/);assert.equal(fs.existsSync(f.absolute),false);
});

test('a folder URL and paths outside Photo-Shoots are rejected',async t=>{
  const f=fixture(t,1,{folder:true});
  await assert.rejects(()=>f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true}),/folder or page/);
  assert.throws(()=>f.importer.createFolder('../outside'),/Invalid/);
  assert.throws(()=>f.importer.read('C:/outside/file.mjs'),/Invalid/);
  assert.equal(galleryInput(sourceUrl+'/i-photo00/A?foo=bar','Wayne-Heim').galleryPath,'/Other/Photo-Shoots/Test-Gallery');
  assert.throws(()=>galleryInput('https://example.com/gallery','Wayne-Heim'),/connected Wayne Heim/);
});

test('literal parser preserves nested metadata and never evaluates arbitrary code',()=>{
  const records=parseGalleryData('export const galleryData = [{id:String.raw`i-test001`,sortOrder:-1,story:`text`,themes:{a:0},keywords:["a"],flag:true,nothing:null}];');
  assert.equal(records[0].sortOrder,-1);assert.deepEqual(records[0].themes,{a:0});
  assert.throws(()=>parseGalleryData('export const galleryData = [{id:"i-test001",title:process.exit(1)}];'),ImportError);
});

test('26-api endpoint reports the new engine and rejects production invocation',async t=>{
  const f=fixture(t);const live=createHandler({root:f.root,getApi:async()=>f.fake.api,isLocal:()=>true});
  const listing=await live({httpMethod:'GET',queryStringParameters:{action:'list'}});
  assert.equal(JSON.parse(listing.body).scraperVersion,'26-api');
  const production=createHandler({root:f.root,getApi:async()=>{throw Error('must not call');},isLocal:()=>false});
  assert.equal((await production({httpMethod:'POST',queryStringParameters:{action:'start'},body:'{}'})).statusCode,403);
});

test('seeded album size metadata avoids redundant image requests and shares XL lookup',async()=>{
  const calls=[];let active=0,peak=0;
  const api=async uri=>{
    calls.push(uri);active++;peak=Math.max(peak,active);
    await new Promise(resolve=>setTimeout(resolve,10));active--;
    const x2=uri.endsWith('!sizex2large');
    return {Response:{[x2?'ImageSizeX2Large':'ImageSizeXLarge']:{Url:imageUrl('seed001',x2?'X2':'XL')}}};
  };
  const result=await fetchImageUrls('i-seed001',['src','srcXL','srcL','srcX2','srcOriginal'],api,{
    image:{ImageKey:'seed001',Serial:4,Uri:'/api/v2/album/TEST01/image/seed001-4'},
    details:{ImageSizeLarge:{Url:imageUrl('seed001','L')},ImageSizeOriginal:{Url:imageUrl('seed001','O')}},
  });
  assert.deepEqual(calls.sort(),['/api/v2/image/seed001-4!sizex2large','/api/v2/image/seed001-4!sizexlarge']);
  assert.equal(peak,2);assert.equal(result.values.src,result.values.srcXL);assert.deepEqual(result.unavailable,[]);
});

test('Windows checkpoint replacement retries only transient file errors',async()=>{
  let attempts=0;
  await replaceWithRetry('from','to',()=>{if(++attempts<3)throw Object.assign(Error('busy'),{code:'EPERM'});});
  assert.equal(attempts,3);
  await assert.rejects(()=>replaceWithRetry('from','to',()=>{throw Object.assign(Error('disk full'),{code:'ENOSPC'});}),/disk full/);
});

test('retry resumes saved progress and recovers the newer completed temporary checkpoint',async t=>{
  const f=fixture(t,BATCH_SIZE*2+1);
  const start=await f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true});
  const checkpoint=path.join(f.root,'tmp','photo-shoot-26-api',start.sessionId+'.json');
  const old=fs.readFileSync(checkpoint,'utf8');
  const next=await f.importer.next(start.sessionId);
  fs.copyFileSync(checkpoint,checkpoint+'.tmp');fs.writeFileSync(checkpoint,old);
  const resumed=await f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true});
  assert.equal(resumed.sessionId,start.sessionId);assert.equal(resumed.resumed,true);assert.equal(resumed.scanned,next.scanned);
  const advanced=await f.importer.next(start.sessionId);assert.equal(advanced.scanned,BATCH_SIZE*2);
  assert.equal(fs.existsSync(checkpoint+'.tmp'),false);
  let progress=await f.importer.next(start.sessionId);await f.importer.commit(progress.sessionId);
  const records=parseGalleryData(fs.readFileSync(f.absolute,'utf8'));
  assert.equal(records.length,BATCH_SIZE*2+2);assert.equal(new Set(records.map(item=>item.id)).size,records.length);
});

test('a failed batch waits for workers and leaves checkpoint progress unchanged',async t=>{
  const f=fixture(t,3,{failImage:'photo01'});
  const state=await f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true});
  const checkpoint=path.join(f.root,'tmp','photo-shoot-26-api',state.sessionId+'.json');
  const original=fs.readFileSync(checkpoint,'utf8');
  await assert.rejects(()=>f.importer.next(state.sessionId),/Simulated API failure/);
  assert.equal(fs.readFileSync(checkpoint,'utf8'),original);assert.equal(fs.existsSync(checkpoint+'.lock'),false);
});

test('a successful final file write is recognized after its confirmation checkpoint fails',async t=>{
  const f=fixture(t,1);const {progress,result}=await capture(f.importer,f.outputPath);
  const checkpoint=path.join(f.root,'tmp','photo-shoot-26-api',progress.sessionId+'.json');
  const state=JSON.parse(fs.readFileSync(checkpoint,'utf8'));
  state.status='publishing';state.publishedDigest=crypto.createHash('sha256').update(fs.readFileSync(f.absolute,'utf8')).digest('hex');
  fs.writeFileSync(checkpoint,JSON.stringify(state));
  const resumed=await f.importer.start({galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true});
  assert.equal(resumed.sessionId,state.id);assert.deepEqual(await f.importer.commit(state.id),result);
});

test('owner identity is verified once across a sequence of batches',async t=>{
  const f=fixture(t,BATCH_SIZE+1);let verifications=0;
  const handler=createHandler({root:f.root,isLocal:()=>true,getApi:async()=>{verifications++;return f.fake.api;}});
  const call=async(action,body)=>{
    const result=await handler({httpMethod:'POST',queryStringParameters:{action},body:JSON.stringify(body)});
    assert.equal(result.statusCode,200);return JSON.parse(result.body);
  };
  let progress=await call('start',{galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true});
  while(!progress.complete)progress=await call('next',{sessionId:progress.sessionId});
  assert.equal(verifications,1);
});

test('explicit ESM entry serves the existing local admin actions through Request/Response',async t=>{
  const f=fixture(t,1);
  const handler=createRequestHandler(createHandler({root:f.root,getApi:async()=>f.fake.api,isLocal:()=>true}));
  const base='http://localhost/.netlify/functions/photoShootScraperApi?action=';
  const listing=await handler(new Request(base+'list'));
  assert.equal(listing.status,200);assert.equal(listing.headers.get('content-type'),'application/json');
  assert.equal((await listing.json()).scraperVersion,'26-api');
  const call=async(action,body)=>{
    const response=await handler(new Request(base+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
    assert.equal(response.status,200);return response.json();
  };
  let progress=await call('start',{galleryUrl:sourceUrl,outputPath:f.outputPath,isNewFile:true});
  progress=await call('next',{sessionId:progress.sessionId});
  const result=await call('commit',{sessionId:progress.sessionId});
  assert.equal(result.stats.added,1);assert.equal(parseGalleryData(fs.readFileSync(f.absolute,'utf8'))[0].id,GHOST_ID);
  const options=await handler(new Request(base+'list',{method:'OPTIONS'}));
  assert.equal(options.status,204);assert.equal(await options.text(),'');
  const malformed=await handler(new Request(base+'start',{method:'POST',body:'broken json'}));
  assert.equal(malformed.status,400);assert.equal((await malformed.json()).error,'Invalid JSON request.');
});

test('plain-text runtime errors are readable and never exposed as JSON parser errors',async()=>{
  await assert.rejects(()=>readCaptureResponse(new Response('ReferenceError: module is not defined in ES module scope',{status:500})),error=>{
    assert.match(error.message,/local scraper service/);assert.doesNotMatch(error.message,/Unexpected token|ReferenceError/);
    assert.equal(error.retryable,true);return true;
  });
  await assert.rejects(()=>readCaptureResponse(new Response(JSON.stringify({error:'Wait for SmugMug',retryable:false}),{status:429})),error=>error.message==='Wait for SmugMug'&&error.retryable===false);
  assert.deepEqual(await readCaptureResponse(new Response('{"success":true}')),{success:true});
});
