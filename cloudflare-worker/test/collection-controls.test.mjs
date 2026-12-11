import test from 'node:test';import assert from 'node:assert/strict';
import {renderCollectionFilters,COLLECTION_ACTION_LABELS} from '../src/analytics/v3/collection-controls.js';
import {getV3CoreSummary} from '../src/analytics/v3/queries.js';

test('the filter cell counts uses and exposes every control, including a genuine empty state',()=>{
 const empty=renderCollectionFilters();assert.match(empty,/>0<\/strong>/);assert.match(empty,/No filter actions recorded/);
 for(const label of Object.values(COLLECTION_ACTION_LABELS))assert.ok(empty.includes(label.replaceAll("'",'&#39;')));
 const html=renderCollectionFilters({actions:[{label:'Theme',count:3},{label:'OIM-1 only',count:2},{label:'Other event',count:99}]});
 assert.match(html,/>5<\/strong>/);assert.doesNotMatch(html,/No filter actions recorded/);assert.doesNotMatch(html,/Other event/);
});

test('the filter cell escapes untrusted labels and displays the existing update behavior',()=>{
 const html=renderCollectionFilters({themes:[{label:'<script>alert(1)</script>',count:4}],galleries:[{label:'/Galleries/A&B/all',count:2}]});
 assert.doesNotMatch(html,/<script>/);assert.match(html,/&lt;script&gt;/);assert.match(html,/A&amp;B/);assert.match(html,/Update with new rows/);
});

test('the stats query reads filter dimensions through its existing compact batch, without raw reads or another endpoint',async()=>{
 const statements=[];let batches=0;
 const env={DB:{prepare(sql){const statement={sql,bind(){return this;}};statements.push(statement);return statement;},async batch(){
  batches++;return Array.from({length:9},(_,index)=>({results:index===2?[
   {dimension:'collection_action',label:'Theme',count:7},{dimension:'collection_theme',label:'Horses',count:4},
   {dimension:'collection_series',label:'Sketch',count:3},{dimension:'collection_gallery',label:'/Galleries/Test',count:7},
  ]:[]}));
 }}};
 const summary=await getV3CoreSummary(env);
 assert.equal(batches,1);assert.equal(statements.length,9);
 assert.ok(statements.every(statement=>!statement.sql.includes('FROM raw_events')));
 assert.deepEqual(summary.collectionFilters,{actions:[{label:'Theme',count:7}],themes:[{label:'Horses',count:4}],series:[{label:'Sketch',count:3}],galleries:[{label:'/Galleries/Test',count:7}]});
 assert.ok(statements.some(statement=>statement.sql.includes("'collection_action'")));
});
