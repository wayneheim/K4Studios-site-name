import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createConverter,sourceSnapshot,REGISTRY,SNAPSHOTS,LISTS,PAGES,MANIFEST}=require('../netlify/lib/expedition-converter.cjs');
const {createHandler}=require('../netlify/lib/expedition-converter-handler.cjs');
const source='src/data/Other/Photo-Shoots/Test/Old-Shoot-2025.mjs';
const tracking=source.replace('.mjs','.graduated.json');
const href='/Galleries/Test';
const galleryUrl='https://wayne-heim.smugmug.com/Other/Photo-Shoots/Test/Old-Shoot-2025';
const image=id=>({id,title:'Saved title',srcM:`https://photos.smugmug.com/Other/Photo-Shoots/Test/Old-Shoot-2025/${id}/0/token/M/photo-M.jpg`,srcL:`https://photos.smugmug.com/Other/Photo-Shoots/Test/Old-Shoot-2025/${id}/0/token/L/photo-L.jpg`,sortOrder:1});
function fixture(t,extra={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'k4-expedition-conversion-'));
  t.after(()=>{assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));assert.ok(path.basename(root).startsWith('k4-expedition-conversion-'));fs.rmSync(root,{recursive:true,force:true});});
  const write=(file,text)=>{fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),text);};
  const json=(file,data)=>write(file,JSON.stringify(data,null,2)+'\n');
  const records=[{id:'i-k4studios',title:'Ghost'},image('i-A1'),image('i-B2'),image('i-Archive3'),image('i-Scrape4')];
  const writeSource=()=>write(source,'export const galleryData = '+JSON.stringify(records)+';\n');writeSource();
  json(REGISTRY,[]);json(SNAPSHOTS,{generatedAt:'2020-01-01T00:00:00Z',galleries:{}});
  write(LISTS,'export default {};\n');write(PAGES,'export default {};\n');
  json(MANIFEST,{'i-A1':['/Galleries/Test/Color'],'i-b2':['/Galleries/Another/Color'],'i-Archive3':['/Other/Archive'],'i-Scrape4':['/Other/Photo-Shoots/Test/Old-Shoot-2025'],'i-k4studios':['/Galleries/Test']});
  write('src/data/Galleries/Test/landingstones.ts','export default [];');write('src/pages/Galleries/Test.astro','---\nexport const prerender = true;\n---\n<h1>Test</h1>');
  const converter=createConverter({root,now:()=>new Date('2026-12-02T01:30:00Z'),...extra});
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  const input={sourceDataset:source,title:'Old Shoot 2025',slug:'old-shoot-2025',year:2025,galleryUrl,graduationHref:href};
  return {root,converter,input,read,write,json,records,writeSource,exists:file=>fs.existsSync(path.join(root,file)),
    create:async()=>{const preview=await converter.preview(input);return converter.create({...input,previewToken:preview.previewToken});}};
}
test('live options and source suggestions identify the saved scrape without any writes',t=>{
  const f=fixture(t),before=f.read(source),registry=f.read(REGISTRY);
  assert.equal(f.converter.options().sources[0].path,source);
  assert.equal(f.converter.options().landings[0].href,href);
  const detail=f.converter.source('/'+source);
  assert.equal(detail.title,'Old Shoot 2025');assert.equal(detail.year,2025);assert.equal(detail.galleryUrl,galleryUrl);assert.equal(detail.total,4);
  assert.equal(f.read(source),before);assert.equal(f.read(REGISTRY),registry);assert.equal(f.exists(tracking),false);
});
test('preview uses live manifest homes, excludes archives and scrapes, preserves first dates, and does not write',async t=>{
  const f=fixture(t);f.json(tracking,{'i-A1':'2023-02-01','i-Older':'2020-01-01'});const before=f.read(tracking);
  const review=await f.converter.preview(f.input);
  assert.equal(review.total,4);assert.equal(review.matched,2);assert.equal(review.newGraduations,1);assert.equal(review.date,'2026-12-01');
  assert.deepEqual(review.matchedImages.map(image=>image.id),['i-A1','i-B2']);assert.equal(review.refreshIntegration,'pending');
  assert.equal(f.read(tracking),before);assert.deepEqual(JSON.parse(f.read(REGISTRY)),[]);
});
test('creation prepares all shared registrations, products and pagination inputs while leaving the master unchanged',async t=>{
  const f=fixture(t);f.json(tracking,{'i-A1':'2023-02-01'});const master=f.read(source);
  const result=await f.create();assert.equal(result.created,true);assert.match(result.notice,/refresh integration is pending/);
  assert.equal(f.read(source),master);
  assert.deepEqual(JSON.parse(f.read(tracking)),{'i-A1':'2023-02-01','i-B2':'2026-12-01'});
  const entry=JSON.parse(f.read(REGISTRY))[0];assert.equal(entry.sourceDataset,source);assert.equal(entry.graduationHref,href);assert.equal(entry.refreshIntegration,'pending');
  const saved=JSON.parse(f.read(SNAPSHOTS)).galleries[entry.slug];assert.equal(saved.images.length,4);assert.equal(saved.images[0].key,'A1');assert.equal(saved.images[0].srcL,f.records[1].srcL);
  assert.match(f.read(LISTS),/Old-Shoot-2025\.graduated\.json/);assert.match(f.read(PAGES),/"old-shoot-2025":1/);
  assert.equal(f.exists(REGISTRY+'.conversion.lock'),false);
});
test('a second conversion preserves every earlier listing and graduation file',async t=>{
  const f=fixture(t);await f.create();const before=f.read(tracking);
  const other='src/data/Other/Photo-Shoots/Test/Another.mjs';f.write(other,'export const galleryData = '+JSON.stringify([image('i-B2')])+';');
  const input={...f.input,sourceDataset:other,title:'Another',slug:'another',galleryUrl:galleryUrl+'-Another'};
  const preview=await f.converter.preview(input);await f.converter.create({...input,previewToken:preview.previewToken});
  assert.equal(JSON.parse(f.read(REGISTRY)).length,2);assert.equal(f.read(tracking),before);
  assert.equal(Object.keys(JSON.parse(f.read(SNAPSHOTS)).galleries).length,2);
  assert.equal(JSON.parse(f.read(other.replace('.mjs','.graduated.json')))['i-B2'],'2026-12-01');
});
test('source, manifest and form changes invalidate a preview before any writes',async t=>{
  for(const mutate of [f=>f.write(source,f.read(source)+'\n'),f=>f.json(MANIFEST,{'i-A1':['/Galleries/Test/Color']}),f=>{f.input.title='Changed title';}]){
    const f=fixture(t),preview=await f.converter.preview(f.input);mutate(f);
    await assert.rejects(()=>f.converter.create({...f.input,previewToken:preview.previewToken}),/changed.*Scan again/);
    assert.deepEqual(JSON.parse(f.read(REGISTRY)),[]);assert.equal(f.exists(tracking),false);
  }
});
test('repeat sources, page collisions, invalid destinations and traversal are refused',async t=>{
  const f=fixture(t);
  await assert.rejects(()=>f.converter.preview({...f.input,sourceDataset:'src/data/Other/Photo-Shoots/../../Escape.mjs'}),/Invalid/);
  await assert.rejects(()=>f.converter.preview({...f.input,graduationHref:'https://example.com'}),/landing/);
  await assert.rejects(()=>f.converter.preview({...f.input,galleryUrl:galleryUrl+'/i-A1'}),/gallery URL/);
  await assert.rejects(()=>f.converter.preview({...f.input,slug:'../bad'}),/page address/);
  await f.create();await assert.rejects(()=>f.converter.preview(f.input),/already has/);
});
test('invalid existing tracking data aborts without registering a listing',async t=>{
  const f=fixture(t);f.write(tracking,'{broken');
  await assert.rejects(()=>f.converter.preview(f.input),/graduation file is invalid/);assert.deepEqual(JSON.parse(f.read(REGISTRY)),[]);
});
test('failed file publication rolls back previous tracking, generated imports and snapshots',async t=>{
  const f=fixture(t,{io:{...fs,renameSync(from,to){if(to.endsWith('registry.json'))throw Object.assign(Error('Fixture failure'),{code:'EIO'});return fs.renameSync(from,to);}}});
  f.json(tracking,{'i-Older':'2020-01-01'});
  const before=Object.fromEntries([REGISTRY,SNAPSHOTS,LISTS,PAGES,tracking].map(file=>[file,f.read(file)]));
  await assert.rejects(f.create,/Fixture failure/);
  for(const [file,contents] of Object.entries(before))assert.equal(f.read(file),contents,file+' restored');
  assert.equal(f.exists(REGISTRY+'.conversion.lock'),false);
});
test('rollback removes a newly created tracking file rather than leaving a false graduation',async t=>{
  const f=fixture(t,{io:{...fs,renameSync(from,to){if(to.endsWith('registry.json'))throw Error('Fixture failure');return fs.renameSync(from,to);}}});
  await assert.rejects(f.create,/Fixture failure/);assert.equal(f.exists(tracking),false);
});
test('missing display URLs come from the owner API once, never change the master, and survive later builds',async t=>{
  const calls=[];
  const f=fixture(t,{getApi:async()=>async uri=>{
    calls.push(uri);return {Response:{Image:{ImageKey:'B2',Uri:'/api/v2/image/B2-0',Uris:{ImageSizeDetails:{Uri:'/sizes/B2'}}}},Expansions:{'/sizes/B2':{ImageSizeDetails:{ImageSizeMedium:{Url:image('i-B2').srcM},ImageSizeLarge:{Url:image('i-B2').srcL}}}}};
  }});
  f.records[2]={id:'i-B2',title:'Missing URLs'};f.writeSource();const before=f.read(source);
  await assert.rejects(()=>f.converter.preview(f.input),error=>error.code==='MISSING_IMAGE_URLS'&&error.missingCount===1);
  assert.equal(calls.length,0);assert.equal(f.exists(tracking),false);
  f.input.allowApiFetch=true;
  await f.create();assert.equal(calls.length,1);assert.equal(f.read(source),before);
  const saved=JSON.parse(f.read(SNAPSHOTS)).galleries['old-shoot-2025'];
  const later=sourceSnapshot(f.records.slice(1),f.input,saved.images);
  assert.equal(later.images[1].srcL,image('i-B2').srcL);
});
test('non-local callers cannot read or write the conversion endpoint',async t=>{
  const f=fixture(t);const handler=createHandler({root:f.root,isLocal:()=>false});
  for(const httpMethod of ['GET','POST'])assert.equal((await handler({httpMethod,queryStringParameters:{action:'options'}})).statusCode,403);
  assert.deepEqual(JSON.parse(f.read(REGISTRY)),[]);
});

test('an in-flight importer keeps its graduation lock and the conversion writes nothing',async t=>{
  const f=fixture(t);const preview=await f.converter.preview(f.input);f.write(tracking+'.lock','');
  await assert.rejects(()=>f.converter.create({...f.input,previewToken:preview.previewToken}),/An import is saving/);
  assert.equal(f.exists(tracking+'.lock'),true);assert.equal(f.exists(tracking),false);
  assert.deepEqual(JSON.parse(f.read(REGISTRY)),[]);assert.equal(f.exists(REGISTRY+'.conversion.lock'),false);
});
