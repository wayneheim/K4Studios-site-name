import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {parse} from 'parse5';
import {refreshExpeditions} from '../src/expeditions/worker.js';import sources from '../src/expeditions/sources.generated.js';
import {renderGallery} from '../src/expeditions/render.js';
import {refreshPolicy,DAY} from '../src/expeditions/policy.js';

test('active gallery checks cannot skip a cron slot because of dispatch jitter',()=>{
 const state={mode:'auto',lastChange:'2026-11-30T00:00:00Z',lastCheck:'2026-12-01T04:50:15.919Z'};
 const policy=refreshPolicy(state,Date.parse('2026-12-01T04:55:15.869Z'));
 assert.equal(policy.due,true);assert.equal(policy.nextDue,'2026-12-01T04:55:00.000Z');
 assert.equal(refreshPolicy({...state,lastCheck:'2026-12-01T04:55:15.869Z'},Date.parse('2026-12-01T04:55:30Z')).due,false);
 assert.equal(refreshPolicy({...state,mode:'closed'},Date.parse('2026-12-01T05:00:00Z')).due,false);
});
const templates=JSON.parse(fs.readFileSync('tmp/function-budget-remainder/expedition-templates.json'));
const saved=JSON.parse(fs.readFileSync('src/data/Other/Expeditions/gallerySnapshots.generated.json'));
function photos(html){const ids=[];function walk(node){const a=Object.fromEntries((node.attrs||[]).map(attr=>[attr.name,attr.value]));if(Object.hasOwn(a,'data-lightbox-open'))ids.push(a['data-image-id']);for(const c of node.childNodes||[])walk(c);}walk(parse(html));return ids;}
function fixture(){
 const objects=new Map([['refresh/templates.json',JSON.stringify(templates)]]),writes=[],galleries=sources.map(source=>({...source,images:structuredClone(saved.galleries[source.slug].images),modified:'2026-11-30T00:00:00Z'}));let failAPI=false,failPublish=false;
 const bucket={get:async key=>objects.has(key)?{json:async()=>JSON.parse(objects.get(key))}:null,put:async(key,body)=>{if(failPublish&&key.includes('/pages/2/'))throw Error('Fixture publish failure');const value=typeof body==='string'?body:new TextDecoder().decode(body);objects.set(key,value);writes.push(key);}};
 const fetcher=async value=>{if(failAPI)return new Response('',{status:503});const url=new URL(value),gallery=galleries.find(g=>url.pathname.startsWith(g.albumUri));assert.ok(gallery,'Only approved album requests');
  if(!url.pathname.includes('!')){const keys=url.pathname.split('/').at(-1).split(',');return Response.json({Code:200,Response:{Album:galleries.filter(g=>keys.includes(g.albumUri.split('/').at(-1))).map(g=>({AlbumKey:g.albumUri.split('/').at(-1),ImageCount:g.images.length,LastUpdated:g.modified,ImagesLastUpdated:g.modified,SortMethod:'Date Uploaded',SortDirection:'Descending',Uris:{AlbumImages:{Uri:g.albumUri+'!images'}}}))}});}
  assert.equal(url.pathname,gallery.albumUri+'!images');const start=Number(url.searchParams.get('start'))-1,count=Number(url.searchParams.get('count')),expansions={};const images=gallery.images.slice(start,start+count).map(image=>{const uri='/api/v2/image/'+image.key+'!details';expansions[uri]={ImageSizeDetails:{ImageSizeMedium:{Url:image.thumbnailUrl,Width:image.width,Height:image.height},ImageSizeLarge:{Url:image.srcL,Width:image.width,Height:image.height}}};return {ImageKey:image.key,Title:image.title,Uris:{ImageSizeDetails:{Uri:uri}}};});return Response.json({Code:200,Response:{AlbumImage:images},Expansions:expansions});
 };
 return {env:{EXPEDITIONS:bucket,SMUGMUG_API_KEY:'offline-test-key'},fetcher,objects,writes,galleries,failAPI:value=>failAPI=value,failPublish:value=>failPublish=value};
}
async function quiet(job){const previous=console.log;try{console.log=()=>{};return await job();}finally{console.log=previous;}}
test('all 474 photos survive rendering, canonical pagination and lightbox props',()=>{
 for(const source of sources){const gallery={...saved.galleries[source.slug],...source};const ids=[];for(let page=1;page<=Math.ceil(gallery.images.length/24);page++){const html=renderGallery(templates.galleries[source.slug],gallery,page,'fixture');assert.ok(!html.includes('{{'));const keys=photos(html);assert.deepEqual(keys,gallery.images.slice((page-1)*24,page*24).map(i=>i.key));ids.push(...keys);assert.ok(html.includes('name="k4-expedition-revision"'));assert.ok(html.includes('/expedition-refresh.v1.js'));}assert.equal(new Set(ids).size,gallery.images.length);}
});
test('unchanged runs use one metadata batch and write only the success/check record',async()=>{
 const f=fixture();await quiet(()=>refreshExpeditions(f.env,{trigger:'manual',fetcher:f.fetcher}));const revision=f.objects.get('revision.json');f.writes.length=0;
 const result=await quiet(()=>refreshExpeditions(f.env,{trigger:'manual',fetcher:f.fetcher}));assert.equal(result.lastRun.noChange,true);assert.equal(result.lastRun.apiRequests,1);assert.deepEqual(f.writes,['status.json']);assert.equal(f.objects.get('revision.json'),revision);assert.equal(result.lastRun.htmlWrites,0);assert.equal(result.lastRun.dataWrites,0);assert.equal(result.lastRun.metadataWrites,1);
});
test('changed galleries publish all pages before the pointer, including new pagination and order',async()=>{
 const f=fixture();await quiet(()=>refreshExpeditions(f.env,{trigger:'manual',fetcher:f.fetcher}));const previous=f.objects.get('revision.json');const gallery=f.galleries[0];
 for(let i=0;i<18;i++)gallery.images.unshift({...gallery.images[0],key:'NewImage'+i});gallery.modified='2026-12-01T01:00:00Z';f.writes.length=0;
 const result=await quiet(()=>refreshExpeditions(f.env,{trigger:'manual',fetcher:f.fetcher}));assert.equal(result.lastRun.published,true);assert.ok(result.lastRun.apiRequests<=40);assert.notEqual(f.objects.get('revision.json'),previous);const current=JSON.parse(f.objects.get('revision.json'));assert.equal(current.pages[gallery.slug],12);const seen=[];for(let page=1;page<=12;page++)seen.push(...photos(f.objects.get('revisions/'+current.revision+'/Other/Expeditions/'+gallery.slug+(page>1?'/pages/'+page:'')+'/index.html')));assert.deepEqual(seen,gallery.images.map(image=>image.key));assert.equal(f.writes.at(-2),'revision.json');assert.equal(f.writes.at(-1),'status.json');
});
test('upstream and partial-stage failures keep the previous complete revision selected',async()=>{
 const f=fixture();await quiet(()=>refreshExpeditions(f.env,{trigger:'manual',fetcher:f.fetcher}));const previous=f.objects.get('revision.json');f.failAPI(true);const failed=await quiet(()=>refreshExpeditions(f.env,{trigger:'manual',fetcher:f.fetcher}));assert.ok(failed.lastRun.error);assert.equal(f.objects.get('revision.json'),previous);
 f.failAPI(false);f.galleries[0].images.unshift({...f.galleries[0].images[0],key:'UnpublishedImage'});f.galleries[0].modified='2026-12-01T02:00:00Z';f.failPublish(true);const staged=await quiet(()=>refreshExpeditions(f.env,{trigger:'manual',fetcher:f.fetcher}));assert.ok(staged.lastRun.error);assert.equal(f.objects.get('revision.json'),previous);
});

test('walk-down boundaries, overrides and manual reopening reset correctly',async()=>{
 const now=Date.parse('2027-07-01T00:00:00Z');
 for(const [age,interval]of [[0,300000],[29,300000],[30,DAY],[60,7*DAY],[90,15*DAY],[120,30*DAY],[150,60*DAY],[180,null]])assert.equal(refreshPolicy({lastChange:new Date(now-age*DAY).toISOString()},now).intervalMs,interval);
 assert.equal(refreshPolicy({mode:'pinned',lastChange:'2020-01-01'},now).intervalMs,300000);
 assert.equal(refreshPolicy({mode:'closed',pending:true},now).due,false);
 const f=fixture();await quiet(()=>refreshExpeditions(f.env,{trigger:'manual',fetcher:f.fetcher}));
 let s=JSON.parse(f.objects.get('status.json'));for(const g of Object.values(s.galleries)){g.mode='closed';g.lastChange='2020-01-01';}f.objects.set('status.json',JSON.stringify(s));
 const idle=await quiet(()=>refreshExpeditions(f.env,{fetcher:f.fetcher}));assert.equal(idle.lastRun.apiRequests,0);assert.equal(idle.lastRun.noChange,true);
 f.galleries[0].images.unshift({...f.galleries[0].images[0],key:'Reopened'});f.galleries[0].modified='2026-12-02T00:00:00Z';
 const updated=await quiet(()=>refreshExpeditions(f.env,{trigger:'manual',forceSlug:sources[0].slug,fetcher:f.fetcher}));assert.equal(updated.galleries[sources[0].slug].mode,'auto');assert.equal(updated.galleries[sources[0].slug].tier,'5 minutes');
 assert.equal(updated.galleries[sources[1].slug].mode,'closed');assert.equal(updated.lastRun.dataWrites,1);assert.equal(updated.lastRun.htmlWrites,Math.ceil(f.galleries[0].images.length/24)+1);
});

test('100 active unchanged galleries use four HTTP metadata batches; idle galleries use zero',async()=>{
 const list=Array.from({length:100},(_,i)=>({slug:'gallery-'+i,title:'Gallery '+i,albumUri:'/api/v2/album/key'+i})),now=Date.parse('2026-12-01T00:00:00Z'),stored={galleries:{}};
 const marker={ImageCount:0,LastUpdated:'2026-11-30',ImagesLastUpdated:'2026-11-30',SortMethod:'Date Uploaded',SortDirection:'Descending',Title:''};
 for(const s of list)stored.galleries[s.slug]={lastChange:'2026-11-30',lastCheck:'2026-11-30',mode:'auto',marker};
 const objects=new Map([['status.json',JSON.stringify(stored)],['revision.json',JSON.stringify({revision:'a'.repeat(20)})]]),writes=[];
 const env={SMUGMUG_API_KEY:'offline',EXPEDITIONS:{get:async k=>objects.has(k)?{json:async()=>JSON.parse(objects.get(k))}:null,put:async(k,v)=>{objects.set(k,v);writes.push(k);}}};
 const fetcher=async url=>Response.json({Response:{Album:new URL(url).pathname.split('/').at(-1).split(',').map(AlbumKey=>({...marker,AlbumKey}))}});
 const result=await quiet(()=>refreshExpeditions(env,{now,sources:list,fetcher}));assert.equal(result.lastRun.apiRequests,4);assert.equal(result.lastRun.checkedGalleries,100);assert.deepEqual(writes,['status.json']);
 const idle=await quiet(()=>refreshExpeditions(env,{now:now+1000,sources:list,fetcher}));assert.equal(idle.lastRun.apiRequests,0);
});
