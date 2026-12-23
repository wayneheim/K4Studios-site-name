import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {runRetention,retentionCutoff,retentionRetryAt,RETENTION_TABLES,selectionQuery,deleteQuery,getRetentionStatus,nextRetentionCheck} from '../src/analytics/retention.js';
import {retentionBudget,readRetentionUsage} from '../src/analytics/retention-usage.js';
import worker from '../src/analytics/worker.js';

const now=new Date(),today=now.toISOString().slice(0,10),old='2020-01-01 00:00:00';
function usage(){return {checkedAt:new Date().toISOString(),days:Array.from({length:15},(_,i)=>({day:new Date(now-i*86400000).toISOString().slice(0,10),writes:i?20000:1000,reads:1000})),r2:{bytes:3e9,classA:100000,classB:600000},workerRequests:30000};}
const usageReader=async()=>usage();
function fixture(tableName='image_proxy_fetch_log',sqlClock) {
  const db=new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(new URL('../migrations/2026-12-13-add-analytics-retention.sql',import.meta.url),'utf8'));
  db.exec(fs.readFileSync(new URL('../migrations/2026-12-13-add-retention-backoff.sql',import.meta.url),'utf8'));
  db.exec('CREATE TABLE analytics_v3_state(singleton INTEGER PRIMARY KEY,last_raw_event_id INTEGER); INSERT INTO analytics_v3_state VALUES(1,100)');
  for(const table of RETENTION_TABLES){
    const fields=[...new Set([...table.keys,table.date,table.last,'visitor_id','ip','ip_hash','payload'].filter(Boolean))];
    db.exec(`CREATE TABLE ${table.name} (${fields.map(k=>`${k} ${k==='id'?'INTEGER':'TEXT'}`).join(',')},PRIMARY KEY(${table.keys.join(',')}))${table.keys.includes('id')?'':' WITHOUT ROWID'}`);
  }
  db.prepare('UPDATE analytics_retention_state SET table_index=?').run(RETENTION_TABLES.findIndex(t=>t.name===tableName));
  db.prepare('DELETE FROM analytics_retention_days').run();
  const queries=[],objects=new Map(),io=[];
  let corrupt=false,afterGet=null,putFailure=false;
  function statement(sql,values=[]){
    return {bind:(...v)=>statement(sql,v),async all(){return execute(sql,values,true);},async run(){return execute(sql,values,false);}};
  }
  function execute(sql,values,all){
    queries.push(sql);
    if(sqlClock)sql=sql.replaceAll("'now'",`'${sqlClock().toISOString()}'`);
    const mutates=/^\s*(INSERT|UPDATE|DELETE)/i.test(sql);
    const results=all?db.prepare(sql).all(...values):[];
    let changes=0;
    if(!all)changes=Number(db.prepare(sql).run(...values).changes);
    else if(mutates)changes=Number(db.prepare('SELECT changes() n').get().n);
    return {success:true,results,meta:{changes,rows_written:mutates?changes:0,rows_read:Math.max(results.length,changes),size_after:491000000}};
  }
  const env={RETENTION_ENABLED:'true',RETENTION_USAGE_TOKEN:'test-only',DB:{prepare:statement,async batch(statements){db.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.all());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}},
    ANALYTICS_ARCHIVE:{async put(key,bytes,options){io.push('put');objects.set(key,{bytes:new Uint8Array(bytes),options});if(putFailure)throw Error('Simulated interrupted upload');},async get(key){io.push('get');const obj=objects.get(key);if(afterGet)afterGet();if(!obj)return null;return {arrayBuffer:async()=>corrupt?new Uint8Array([1,2,3]).buffer:obj.bytes.buffer};}}};
  const count=table=>db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
  const insert=(table,row)=>{const cols=Object.keys(row);db.prepare(`INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(()=>'?').join(',')})`).run(...cols.map(k=>row[k]));};
  return {db,env,queries,objects,io,count,insert,setCorrupt:v=>corrupt=v,setAfterGet:fn=>afterGet=fn,setPutFailure:v=>putFailure=v};
}

assert.deepEqual(retentionCutoff(new Date('2026-12-13T04:59:59Z')),{day:'2026-11-13',timestamp:'2026-11-13 05:00:00'});
assert.deepEqual(retentionCutoff(new Date('2026-03-20T12:00:00Z')),{day:'2026-02-19',timestamp:'2026-02-19 05:00:00'});
let b=retentionBudget(usage(),{},now);assert.equal(b.average,20000);assert.equal(b.cap,60000);assert.equal(b.reserve,20000);
const busy=usage();busy.days[0].writes=79000;
assert.equal(retentionBudget(busy,{writes_reserved:1000},now).available,0,'Provider usage plus lagged reservations must preserve reserve');
assert.throws(()=>retentionBudget({...usage(),checkedAt:'2000-01-01T00:00:00Z'},{},now),/expired/);
assert.throws(()=>retentionBudget({...usage(),days:usage().days.slice(0,5)},{},now),/Incomplete/);
assert.throws(()=>retentionBudget({...usage(),r2:{bytes:8e9,classA:0,classB:0}},{},now),/free-tier/);
assert.throws(()=>retentionBudget({...usage(),r2:{bytes:1,classA:800000,classB:0}},{},now),/free-tier/);
assert.equal(retentionBudget(usage(),{reads_reserved:250000},now).availableReads,0);
assert.equal(retentionRetryAt({cap:60000,accountWrites:79000,reserve:20000,availableReads:10000},{writes_reserved:1000},new Date('2026-12-13T20:00:00Z')),'2026-12-14T00:00:00.000Z');
assert.equal(retentionRetryAt({cap:60000,accountWrites:1000,reserve:20000,availableReads:10000},{writes_reserved:1000},new Date('2026-12-13T01:20:00Z')),'2026-12-13T02:00:00.000Z');
assert.equal(nextRetentionCheck(new Date('2026-12-13T23:15:00Z'),'2026-12-14T00:00:00Z'),'2026-12-13T23:58:00.000Z');
assert.equal(nextRetentionCheck(new Date('2026-12-13T23:58:02Z'),'2026-12-14T00:00:00Z'),'2026-12-14T00:58:00.000Z');
assert.equal(nextRetentionCheck(new Date('2026-12-13T18:20:00Z')),'2026-12-13T18:58:00.000Z');
await assert.rejects(()=>readRetentionUsage({}),/Missing scoped/);
await assert.rejects(()=>readRetentionUsage({RETENTION_USAGE_TOKEN:'test',RETENTION_ACCOUNT_ID:'a'.repeat(32)},
  {fetcher:async()=>({ok:true,json:async()=>({errors:[{message:'secret must never be echoed'}]})})}),/rejected/);
{
 const origin='https://edge.k4studios.com',endpoint=origin+'/__k4stats-v3/retention',env={ANALYTICS_PASSWORD:'local-test-only'};
 const auth={Authorization:'Basic '+Buffer.from('k4admin:local-test-only').toString('base64')};
 assert.equal((await worker.fetch(new Request(endpoint,{method:'POST'}),env,{})).status,401);
 assert.equal((await worker.fetch(new Request(endpoint,{method:'POST',headers:{...auth,'Content-Type':'application/json',Origin:'https://elsewhere.invalid'}}),env,{})).status,403);
 const response=await worker.fetch(new Request(endpoint,{method:'POST',headers:{...auth,'Content-Type':'application/json',Origin:origin},body:'{}'}),env,{});
 assert.equal(response.status,200);assert.match(response.headers.get('Cache-Control'),/no-store/);assert.equal((await response.json()).paused,true);
 let job;
 await worker.scheduled({},env,{waitUntil:p=>job=p});await job;
}

{
 const f=fixture();f.insert('image_proxy_fetch_log',{id:1,created_at:old,payload:'archive-me'});
 f.insert('image_proxy_fetch_log',{id:2,created_at:retentionCutoff().timestamp,payload:'boundary-keep'});
 f.insert('image_proxy_fetch_log',{id:3,created_at:'unknown',payload:'invalid-date-keep'});
 const paused=await runRetention({...f.env,RETENTION_USAGE_TOKEN:null},{usageReader});
 assert.equal(paused.paused,true);assert.equal(f.queries.length,0);assert.equal(f.io.length,0);
 const result=await runRetention(f.env,{usageReader,maxBatches:1});assert.equal(result.ok,true,result.status);assert.equal(result.deleted,1);
 assert.equal(f.count('image_proxy_fetch_log'),2);assert.deepEqual(f.io,['put','get']);
 assert.ok(f.queries.findIndex(s=>s.includes('writes_reserved=writes_reserved+?'))<f.queries.findIndex(s=>s.startsWith('DELETE FROM')));
 const stats=await getRetentionStatus(f.env);assert.equal(stats.ledger.deleted_rows,1);assert.ok(stats.ledger.writes_reserved<3000);
 assert.equal(f.objects.size,1);assert.ok([...f.objects.values()][0].options.customMetadata.sha256);
 assert.equal([...f.objects.values()][0].options.storageClass,'Standard');
 f.db.close();
}
{
 const f=fixture('raw_events');for(const id of [1,2,101])f.insert('raw_events',{id,ts:old,visitor_id:`v-${id}`,ip:'198.51.100.42',ip_hash:'hash'});
 const r=await runRetention(f.env,{usageReader,maxBatches:1});assert.equal(r.deleted,2,r.status);assert.equal(f.count('raw_events'),1);
 assert.equal(f.count('analytics_retained_identities'),2);assert.equal(f.db.prepare('SELECT last_raw_event_id n FROM analytics_v3_state').get().n,100);
 f.db.close();
}
{
 const f=fixture('canonical_events');f.insert('canonical_events',{id:1,ts:old,last_seen:now.toISOString(),visitor_id:'active'});
 const r=await runRetention(f.env,{usageReader,maxBatches:1});assert.equal(r.deleted,0,r.status);assert.equal(f.count('canonical_events'),1);f.db.close();
}
for(const mode of ['corrupt','changed','interrupted','missing','cursor-rollback']){
 const f=fixture(mode==='cursor-rollback'?'raw_events':'image_proxy_fetch_log');
 const table=mode==='cursor-rollback'?'raw_events':'image_proxy_fetch_log';
 f.insert(table,{id:1,[table==='raw_events'?'ts':'created_at']:old,payload:'original'});
 if(mode==='corrupt')f.setCorrupt(true);
 if(mode==='changed')f.setAfterGet(()=>f.db.prepare(`UPDATE ${table} SET payload='changed' WHERE id=1`).run());
 if(mode==='cursor-rollback')f.setAfterGet(()=>f.db.prepare('UPDATE analytics_v3_state SET last_raw_event_id=0').run());
 if(mode==='interrupted'||mode==='missing')f.setPutFailure(true);
 const first=await runRetention(f.env,{usageReader,maxBatches:1});
 assert.equal(f.count(table),1,`${mode} must preserve rows`);
 if(mode==='corrupt'||mode==='cursor-rollback')assert.equal(first.ok,false);
 if(mode==='interrupted'||mode==='missing'){
   assert.ok(f.db.prepare('SELECT pending FROM analytics_retention_state').get().pending);
   if(mode==='missing')f.objects.clear();
   f.setPutFailure(false);
   const next=await runRetention(f.env,{usageReader,maxBatches:1});assert.equal(next.ok,true,next.status);
   assert.equal(f.count(table),mode==='missing'?1:0);
   assert.equal(f.io.filter(x=>x==='put').length,1,'Recovery must use the existing archive key');
 }
 f.db.close();
}
{
 const f=fixture();f.insert('image_proxy_fetch_log',{id:1,created_at:old});
 let first=true,other;
 f.setAfterGet(()=>{if(first){first=false;other=runRetention(f.env,{usageReader,maxBatches:1});}});
 const result=await runRetention(f.env,{usageReader,maxBatches:1});assert.equal(result.deleted,1,result.status);
 assert.match((await other).status,/running|lock/);f.db.close();
}
{
 const f=fixture();f.insert('image_proxy_fetch_log',{id:1,created_at:old});
 const noBudget=usage();noBudget.days[0].writes=99999;
 const r=await runRetention(f.env,{usageReader:async()=>noBudget,maxBatches:1});assert.equal(r.paused,true);assert.equal(f.io.length,0);assert.equal(f.count('image_proxy_fetch_log'),1);
 assert.ok(!f.queries.some(s=>/^\s*(UPDATE|INSERT|DELETE)/.test(s)));
 f.db.close();
}
{
 const f=fixture(),busy=usage();busy.days[0].writes=80500;
 let checks=0;
 const reader=async()=>{checks++;return busy;};
 const first=await runRetention(f.env,{usageReader:reader});assert.equal(first.paused,true);assert.equal(checks,1);
 const pause=f.db.prepare('SELECT defer_until FROM analytics_retention_state').get().defer_until;
 assert.equal(pause,new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1)).toISOString());
 const count=f.queries.length;
 const second=await runRetention(f.env,{usageReader:reader});assert.equal(second.paused,true);assert.equal(checks,1,'Deferred jobs must not recheck provider usage');
 assert.equal(f.queries.length-count,1,'Deferred jobs only read the saved state once');
 assert.equal(f.db.prepare('SELECT writes_reserved n FROM analytics_retention_days').get().n,2,'Only the first pause is written/accounted');
 f.db.prepare("UPDATE analytics_retention_state SET defer_until='2020-01-01T00:00:00.000Z'").run();
 await runRetention(f.env,{usageReader:async()=>{checks++;return usage();}});assert.ok(checks>1,'An expired pause must allow fresh verification');
 f.db.close();
}
{
 const finalTime=new Date(`${today}T23:58:00.000Z`);
 const midnight=new Date(+finalTime+120000).toISOString();
 let currentTime=new Date(+finalTime+1000),sqlTime;
 const clock=()=>currentTime;
 const finalSchedule={clock,finalScheduledTime:+finalTime};
 const finalUsage=writes=>{
   const data=usage();data.checkedAt=clock().toISOString();data.days[0].writes=writes;return data;
 };
 const baseline=finalUsage(94000),ledger={writes_reserved:500};
 assert.equal(retentionBudget(baseline,ledger,clock()).available,0);
 assert.equal(retentionBudget(baseline,ledger,clock(),true).available,475);
 assert.equal(retentionBudget(finalUsage(95000),ledger,clock(),true).available,0);
 assert.equal(retentionBudget(finalUsage(1000),ledger,clock(),true).available,3000);
 assert.equal(retentionBudget(baseline,{...ledger,reads_reserved:250000},clock(),true).availableReads,0);

 const f=fixture('image_proxy_fetch_log',()=>sqlTime||clock());
 for(let id=1;id<=251;id++)f.insert('image_proxy_fetch_log',{id,created_at:old});
 f.db.prepare('UPDATE analytics_retention_state SET defer_until=?').run(midnight);
 let usageChecks=0;
 const reader=async()=>{usageChecks++;return finalUsage(94000);};
 const manual=await runRetention(f.env,{clock,usageReader:reader});
 assert.equal(manual.paused,true);assert.equal(usageChecks,0);
 const dry=await runRetention(f.env,{...finalSchedule,usageReader:async()=>finalUsage(95000)});
 assert.equal(dry.paused,true);assert.deepEqual(f.io,[]);
 assert.ok(!f.queries.some(s=>/^\s*(UPDATE|INSERT|DELETE)/.test(s)));
 const result=await runRetention(f.env,{...finalSchedule,usageReader:reader});
 assert.equal(result.deleted,250,result.status);
 assert.equal(usageChecks,2);assert.deepEqual(f.io,['put','get']);
 assert.equal(f.db.prepare('SELECT defer_until FROM analytics_retention_state').get().defer_until,midnight);
 const duplicate=await runRetention(f.env,{...finalSchedule,usageReader:reader});
 assert.match(duplicate.status,/already checked/);assert.equal(usageChecks,2);
 f.db.close();

 const delayed=fixture('image_proxy_fetch_log',()=>sqlTime||clock());
 delayed.insert('image_proxy_fetch_log',{id:1,created_at:old});
 // SQLite executes the delete after lease expiry, even though the Worker clock passed its check.
 delayed.setAfterGet(()=>{sqlTime=new Date(+finalTime+105000);});
 const expired=await runRetention(delayed.env,{...finalSchedule,usageReader:reader});
 assert.equal(expired.ok,false);assert.equal(expired.deleted,0);
 assert.equal(delayed.count('image_proxy_fetch_log'),1);assert.equal(delayed.objects.size,1);
 assert.ok(delayed.db.prepare('SELECT pending FROM analytics_retention_state').get().pending);
 const checksBeforeLateDelivery=usageChecks;
 currentTime=new Date(midnight);
 const late=await runRetention(delayed.env,{...finalSchedule,usageReader:reader});
 assert.match(late.status,/outside its UTC window/);assert.equal(usageChecks,checksBeforeLateDelivery);
 delayed.db.close();
}
// Exercise deletion and date protection for EVERY allowed table/key shape.
for(const table of RETENTION_TABLES){
 const f=fixture(table.name),expired={},recent={};
 for(const key of table.keys){expired[key]=key==='id'?1:key==='day'?'2020-01-01':`old-${key}`;recent[key]=key==='id'?2:key==='day'?today:`new-${key}`;}
 expired[table.date]=table.daily?'2020-01-01':old;recent[table.date]=table.daily?today:new Date().toISOString();
 if(table.last){expired[table.last]=old;recent[table.last]=new Date().toISOString();}
 if(table.identities){expired.visitor_id='retained-visitor';expired.ip_hash='retained-ip-hash';}
 f.insert(table.name,expired);f.insert(table.name,recent);
 const result=await runRetention(f.env,{usageReader});assert.equal(result.deleted,1,table.name+': '+result.status);
 assert.equal(f.count(table.name),1,table.name+' must preserve current data');
 if(table.identities)assert.equal(f.count('analytics_retained_identities'),1,table.name+' must preserve its identity');
 f.db.close();
}
// Every allow-listed key shape must compile and use indexed candidate lookups.
{
 const f=fixture();for(let id=1;id<=600;id++)f.insert('image_proxy_fetch_log',{id,created_at:old,payload:'bounded backlog'});
 for(const expected of [250,250,100]){const r=await runRetention(f.env,{usageReader});assert.equal(r.deleted,expected,r.status);}
 assert.equal(f.count('image_proxy_fetch_log'),0);assert.equal(f.objects.size,3);
 assert.equal(f.db.prepare('SELECT deleted_rows n FROM analytics_retention_days').get().n,600);
 f.db.close();
}
{
 const f=fixture();for(const table of RETENTION_TABLES){
   const columns=f.db.prepare(`PRAGMA table_info(${table.name})`).all().map(c=>c.name);
   const select=selectionQuery(table,table.keys.map(k=>k==='id'?0:''),100);
   const plans=f.db.prepare('EXPLAIN QUERY PLAN '+select.sql).all(...select.values);
   assert.ok(!plans.some(p=>/TEMP B-TREE/.test(p.detail)),table.name);
   const plan=f.db.prepare('EXPLAIN QUERY PLAN '+deleteQuery(table,columns)).all('[]','fixture',today);
   assert.ok(!plan.some(p=>/SCAN candidate\b/.test(p.detail)),table.name);
 }
 assert.ok(!RETENTION_TABLES.some(t=>/visitor_facts|blocked_ips|suspected_bots|checkout|serp|state|settings/.test(t.name)));
 f.db.close();
}
console.log('Retention passed: Eastern/DST cutoff, account budgets, fail-closed usage/archive guards, indexed exact-snapshot deletion, identities, active sessions/cursors, corrupt/interrupted backups, resume and concurrency.');
