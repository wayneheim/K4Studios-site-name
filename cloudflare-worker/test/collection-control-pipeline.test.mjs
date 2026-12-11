import test from 'node:test';import assert from 'node:assert/strict';
import worker from '../src/analytics/worker.js';
import {normalizeCollectionControl,encodeCollectionControl,decodeCollectionControl} from '../../src/utils/collectionControlEvent.mjs';
import {buildV3RollupBatch,summarizeV3Rollup} from '../src/analytics/v3/model.js';

const control=(action='theme',overrides={})=>({version:1,action,eventId:crypto.randomUUID(),eventTsMs:Date.now(),eventOrder:1,
 selection:{theme:'horses',horizontal:true,vertical:true,favorites:false,oim:true,series:'sketch',searchActive:true},resultCount:0,...overrides});

test('the bounded collection contract preserves selection and identity while stripping query text and unknown fields',()=>{
 const data=control();data.searchText='private search';data.selection.query='private search';
 const normalized=decodeCollectionControl(encodeCollectionControl(data));
 assert.equal(normalized.eventId,data.eventId);assert.equal(normalized.resultCount,0);assert.equal(normalized.selection.oim,true);
 assert.ok(!JSON.stringify(normalized).includes('private search'));
 for(const bad of [control('__proto__'),control('theme',{resultCount:-1}),control('theme',{eventId:'bad'}),control('theme',{resultCount:1.5})])assert.equal(normalizeCollectionControl(bad),null);
 assert.equal(decodeCollectionControl('not metadata'),null);assert.equal(decodeCollectionControl('collection:v1:{'),null);
});

async function collect(body){
 const writes=[],pending=[];
 const env={DB:{prepare(sql){
  return {bind(...values){return {async run(){writes.push({sql,values});return {success:true,meta:{changes:1}};}};}};
 }}};
 const request=new Request('https://edge.k4studios.com/__k4e',{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8',Origin:'https://www.k4studios.com','User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36','CF-Connecting-IP':'198.51.100.33'},body:JSON.stringify(body)});
 const response=await worker.fetch(request,env,{waitUntil(promise){pending.push(promise);}});await Promise.all(pending);return{response,writes};
}

test('the production collector accepts a simple POST and writes versioned metadata through existing raw columns',async()=>{
 const data=control();const {response,writes}=await collect({event:'collection_control',session_id:'collection-session',visitor_id:'collection-visitor',page_path:'/Galleries/Test/Gallery/all',gallery_id:'/Galleries/Test/Gallery',collection_control:data,event_ts_ms:data.eventTsMs,event_order:data.eventOrder});
 assert.equal(response.status,204);assert.equal(response.headers.get('access-control-allow-origin'),'https://www.k4studios.com');
 const inserts=writes.filter(write=>write.sql.includes('INSERT INTO raw_events'));assert.equal(inserts.length,1);
 const columns=inserts[0].sql.match(/raw_events\s*\(([^)]+)\)/)[1].split(',').map(value=>value.trim());
 const row=Object.fromEntries(columns.map((column,index)=>[column,inserts[0].values[index]]));
 assert.equal(row.event_type,'collection_control');assert.equal(row.source,'js');assert.equal(row.source_layer,'collection_control_theme_v1');
 assert.equal(decodeCollectionControl(row.target_id).eventId,data.eventId);assert.equal(row.page,'/Galleries/Test/Gallery/all');
 assert.equal(columns.includes('collection_meta'),false);
});

test('invalid control metadata or a non-collection page is rejected without storage writes',async()=>{
 for(const body of [{event:'collection_control',page_path:'/Galleries/Test/all'},
  {event:'collection_control',page_path:'/cart',collection_control:control()}]){
  const {response,writes}=await collect(body);assert.equal(response.status,400);assert.equal(writes.length,0);
 }
});

test('V3 rollups count control uses, selected themes and series without manufacturing image views or cart events',()=>{
 const base={ts:new Date().toISOString(),event_type:'collection_control',source:'js',source_layer:'collection_control_theme_v1',session_id:'control-session',visitor_id:'control-visitor',page:'/Galleries/Test/Gallery/all',country:'US',cf_asn:10796,ip:'198.51.100.33',ua:'Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36'};
 const batch=buildV3RollupBatch(['theme','oim','series','clear'].map((action,index)=>({...base,id:index+1,target_id:encodeCollectionControl(control(action))})));
 const summary=summarizeV3Rollup(batch);
 assert.equal(summary.collectionFilters.actions.reduce((sum,row)=>sum+row.count,0),4);
 assert.deepEqual(summary.collectionFilters.themes,[{label:'horses',count:1}]);assert.deepEqual(summary.collectionFilters.series,[{label:'Sketch',count:1}]);
 assert.deepEqual(summary.collectionFilters.galleries,[{label:'/Galleries/Test/Gallery',count:4}]);
 assert.ok(summary.actionGroups.some(row=>row.label==='Collection filters'&&row.count===4));
 assert.ok(summary.cartFunnel.every(row=>row.count===0));assert.equal(summary.counts.image_views,0);
 const invalid=summarizeV3Rollup(buildV3RollupBatch([{...base,id:10,target_id:'not a control snapshot'}]));
 assert.equal(invalid.collectionFilters.actions.length,0);assert.ok(!invalid.actionGroups.some(row=>row.label==='Collection filters'));
});
