import {getV3Window, easternDayStartSql} from './v3/queries.js';
import {readRetentionUsage, retentionBudget, RETENTION_LIMITS as LIMITS} from './retention-usage.js';

// Explicit allow-list: identity, fraud, SERP, settings, commerce and cursors
// are deliberately absent. Session expiry uses LAST activity, not first seen.
export const RETENTION_TABLES = [
  {name:'image_proxy_fetch_log', keys:['id'], date:'created_at'},
  {name:'raw_events', keys:['id'], date:'ts', cursor:true, identities:true},
  {name:'canonical_events', keys:['id'], date:'ts', last:'last_seen', identities:true},
  {name:'canonical_events_v2', keys:['id'], date:'occurred_at', identities:true},
  {name:'edge_events', keys:['id'], date:'created_at'},
  {name:'session_facts_v2', keys:['session_id'], date:'last_seen_at', identities:true},
  {name:'analytics_v3_daily_metrics', keys:['day'], date:'day', daily:true},
  {name:'analytics_v3_daily_dimensions', keys:['day','dimension','label'], date:'day', daily:true},
  {name:'analytics_v3_daily_images', keys:['day','image_id','page_path'], date:'day', daily:true},
  {name:'analytics_v3_daily_image_geography', keys:['day','image_id','country','region','city'], date:'day', daily:true},
  {name:'analytics_v3_daily_visitors', keys:['day','visitor_id'], date:'day', daily:true, identities:true},
  {name:'analytics_v3_daily_sessions', keys:['day','session_id'], date:'day', daily:true, identities:true},
  {name:'crawler_status_daily', keys:['day','ip_hash','bot_name'], date:'day', daily:true, identities:true},
];
// Free Workers allow 10ms CPU and 50 subrequests. One bounded batch per
// invocation leaves room for the archive verification and recovery protocol.
const BATCH_ROWS = 250, READ_RESERVATION = 5000;
const quote = name => {if (!/^\w+$/.test(name)) throw Error('Invalid retention identifier'); return `"${name}"`;};
const keyOf = (table,row) => table.keys.map(key => row[key]);
const tuple = parts => parts.length === 1 ? parts[0] : `(${parts.join(',')})`;
const snapshotValue = column => `json_extract(s.value,'$.${column}')`;
const utcDay = date => date.toISOString().slice(0,10);
const nextUtcDay = now => Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1);
const CHECK_MINUTE = 58;

export function nextRetentionCheck(now, deferUntil) {
  const finalCheck = nextUtcDay(now) - (60-CHECK_MINUTE)*60000;
  const hourly = Math.floor(now.getTime()/3600000)*3600000 + CHECK_MINUTE*60000;
  const next = hourly > now ? hourly : hourly + 3600000;
  if (!deferUntil) return new Date(next).toISOString();
  const deferred = Date.parse(deferUntil);
  if (deferred === nextUtcDay(now) && finalCheck > now) return new Date(finalCheck).toISOString();
  return new Date(next + Math.max(0,Math.ceil((deferred-next)/3600000))*3600000).toISOString();
}
export function retentionRetryAt(budget,ledger,now=new Date()) {
  const dailyStop=budget.cap-Number(ledger.writes_reserved||0)<20
    || LIMITS.writes-budget.accountWrites-Number(ledger.writes_reserved||0)-budget.reserve<20
    || budget.availableReads<4096;
  return dailyStop?new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1)).toISOString()
    :new Date(Math.floor(now.getTime()/3600000)*3600000+3600000).toISOString();
}
const stateFence = `EXISTS (SELECT 1 FROM analytics_retention_state WHERE singleton=1 AND lock_token=? AND julianday(lock_until)>julianday('now'))`;
const deletionFence = `${stateFence} AND strftime('%Y-%m-%d','now')=?`;

export function retentionCutoff(now = new Date()) {
  const day = getV3Window('30d',now).startDay;
  return {day, timestamp:easternDayStartSql(day)};
}

export function selectionQuery(table, progress, cursor = 0, limit = BATCH_ROWS) {
  const where=[], values=[];
  if (progress) {where.push(`${tuple(table.keys.map(quote))}>${tuple(table.keys.map(()=>'?'))}`);values.push(...progress);}
  if (table.cursor) {where.push('id<=?');values.push(cursor);}
  if(!Number.isInteger(limit)||limit<1||limit>BATCH_ROWS)throw Error('Invalid retention batch bound');
  return {sql:`SELECT * FROM ${quote(table.name)}${where.length?' WHERE '+where.join(' AND '):''} ORDER BY ${table.keys.map(quote).join(',')} LIMIT ${limit}`,values};
}

export function deleteQuery(table, columns) {
  const selected = table.keys.map(key=>snapshotValue(key)).join(',');
  const join = table.keys.map(key=>`candidate.${quote(key)} IS ${snapshotValue(key)}`).join(' AND ');
  const unchanged = columns.map(key=>`candidate.${quote(key)} IS ${snapshotValue(key)}`).join(' AND ');
  // Iterate the bounded JSON snapshots, then seek each candidate by primary key.
  // Compare EVERY value again inside the delete transaction: concurrent changes
  // cannot cause deletion of values that were never archived.
  return `DELETE FROM ${quote(table.name)} WHERE ${tuple(table.keys.map(quote))} IN (
    SELECT ${selected} FROM json_each(?) s JOIN ${quote(table.name)} candidate ON ${join}
    WHERE ${unchanged}) AND ${deletionFence}`;
}

function eligible(table,row,cutoff,cursor) {
  const bound = table.daily ? cutoff.day : cutoff.timestamp;
  const normalize = value => {
    const text=String(value || '');
    if(table.daily)return /^\d{4}-\d{2}-\d{2}$/.test(text)?text:'9999';
    if(!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z)?$/.test(text))return '9999';
    return text.replace('T',' ').replace(/Z$/,'');
  };
  return Boolean(row[table.date]) && normalize(row[table.date]) < bound
    && (!table.last || (row[table.last] && normalize(row[table.last]) < bound))
    && (!table.cursor || Number(row.id) <= cursor);
}

async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
async function compress(value) {
  const json = JSON.stringify(value);
  if (new TextEncoder().encode(json).length > 512*1024) throw Error('Archive batch exceeds safe JSON size; cleanup paused');
  return new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
async function unpack(bytes) {
  return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}

function metered(db) {
  const usage={writes:0,reads:0,size:null};
  const inspect = result => {
    if (result?.success === false || !Number.isFinite(result?.meta?.rows_written) || !Number.isFinite(result?.meta?.rows_read))
      throw Error('Missing D1 metering; cleanup paused');
    usage.writes += result.meta.rows_written; usage.reads += result.meta.rows_read;
    if (Number.isFinite(result.meta.size_after)) usage.size=result.meta.size_after;
    return result;
  };
  return {usage,
    async all(sql,values=[]) {return inspect(await db.prepare(sql).bind(...values).all());},
    async run(sql,values=[]) {return inspect(await db.prepare(sql).bind(...values).run());},
    async batch(items) {return (await db.batch(items.map(([sql,values=[]])=>db.prepare(sql).bind(...values)))).map(inspect);},
  };
}

export async function getRetentionStatus(env,{now=new Date()}={}) {
  if (env.RETENTION_ENABLED !== 'true') return null;
  const result=await env.DB.prepare(`SELECT * FROM analytics_retention_state WHERE singleton=1`).all();
  const state=result.results?.[0] || {};
  const dayResult=await env.DB.prepare(`SELECT * FROM analytics_retention_days WHERE day=?`).bind(utcDay(now)).all();
  const ledger=dayResult.results?.[0] || {};
  let usage=null,budget=null;
  const configured=Boolean(env.RETENTION_USAGE_TOKEN && env.ANALYTICS_ARCHIVE);
  const deferred=Boolean(state.defer_until && new Date(state.defer_until)>now);
  let status=!configured?'Paused: waiting for scoped usage access / private archive':state.blocked || state.status;
  try {
    usage=configured?await readRetentionUsage(env,{now,timeoutMs:3000}):JSON.parse(state.usage_snapshot || 'null');
    const history=(await env.DB.prepare('SELECT day,writes_reserved FROM analytics_retention_days WHERE day>=? ORDER BY day LIMIT 32')
      .bind(utcDay(new Date(now-15*86400000))).all()).results;
    if(usage)usage.maintenanceByDay=Object.fromEntries(history.map(row=>[row.day,row.writes_reserved]));
    budget=retentionBudget(usage,ledger,now);
    if(configured && !state.blocked && budget.available<20)status='Paused: normal-traffic reserve / daily cleanup budget reached';
  }catch(error){if(configured)status=error.message;}
  if(deferred && configured && !state.blocked)status='Paused until the saved budget retry time';
  return {configured,status,deferUntil:deferred?state.defer_until:null,
    checkedAt:state.last_check,lastSuccess:state.last_success,sizeBytes:result.meta?.size_after ?? state.size_bytes,
    ledger,budget,lastUsage:usage,hasPending:Boolean(state.pending),
    nextCheck:nextRetentionCheck(now,deferred?state.defer_until:null),
    stale:!deferred && (!state.last_check || now-new Date(state.last_check)>90*60000)};
}

export async function runRetention(env,{clock=()=>new Date(),now=clock(),usageReader=readRetentionUsage,maxBatches=1,finalScheduledTime}={}) {
  // No D1 mutations, archives or usage API calls while configuration is absent.
  if (env.RETENTION_ENABLED!=='true' || !env.RETENTION_USAGE_TOKEN || !env.ANALYTICS_ARCHIVE)
    return {ok:false,paused:true,status:'Waiting for scoped usage access / private archive'};
  const finalRun = finalScheduledTime !== undefined;
  const midnight = nextUtcDay(now), deadline = midnight-15000;
  if (finalRun && (finalScheduledTime!==midnight-(60-CHECK_MINUTE)*60000 || now<finalScheduledTime || now>=deadline))
    return {ok:false,paused:true,status:'Final cleanup skipped outside its UTC window'};
  const started=clock().getTime(), day=utcDay(now), cutoff=retentionCutoff(now), db=metered(env.DB);
  let state=(await db.all('SELECT * FROM analytics_retention_state WHERE singleton=1')).results[0];
  if (!state) throw Error('Retention migration is not installed');
  if (state.blocked) return {ok:false,paused:true,status:state.blocked};
  const deferred=Date.parse(state.defer_until);
  if(deferred>now && !(finalRun && deferred===midnight))
    return {ok:false,paused:true,status:'Cleanup is paused until the budget retry time',retryAt:state.defer_until};
  if(finalRun && Date.parse(state.last_check)>=finalScheduledTime)
    return {ok:false,paused:true,status:'Final cleanup already checked for this UTC day'};
  if (state.lock_token && new Date(state.lock_until)>now) return {ok:false,paused:true,status:'Another cleanup is running'};
  let ledger=(await db.all('SELECT * FROM analytics_retention_days WHERE day=?',[day])).results[0] || {};
  const maintenance=(await db.all('SELECT day,writes_reserved FROM analytics_retention_days WHERE day>=? ORDER BY day LIMIT 32',
    [utcDay(new Date(now-15*86400000))])).results;
  const addMaintenance=usage=>({...usage,maintenanceByDay:Object.fromEntries(maintenance.map(row=>[row.day,row.writes_reserved]))});
  let usage=addMaintenance(await usageReader(env,{now}));
  if (finalRun && clock()>=deadline) return {ok:false,paused:true,status:'Final cleanup skipped at its UTC deadline'};
  let budget=retentionBudget(usage,ledger,clock(),finalRun);
  // A final pass with no room for bookkeeping and one candidate leaves the saved pause intact.
  if (finalRun && (budget.available<20+32+1 || budget.availableReads<4096+READ_RESERVATION
      || (ledger.archive_batches||0)>=LIMITS.batches || (ledger.archive_bytes||0)+LIMITS.compressedBytes>LIMITS.dailyArchiveBytes))
    return {ok:false,paused:true,status:'Final cleanup skipped: time, quota or archive headroom exhausted'};
  if (budget.available < 20 || budget.availableReads < 4096) {
    const retryAt=retentionRetryAt(budget,ledger,now);
    // Save one pause marker, not repeated hourly usage requests. These two small
    // bookkeeping writes are charged to the shared daily maintenance ledger.
    // If the hard allowance itself is nearly exhausted, avoid writing the marker.
    if(budget.accountWrites+Number(ledger.writes_reserved||0)+2<LIMITS.writes-1000
        && Number(ledger.writes_reserved||0)+2<=budget.cap) {
      await db.batch([
        [`UPDATE analytics_retention_state SET defer_until=?,last_check=?,status=?,usage_snapshot=?
          WHERE singleton=1 AND blocked IS NULL AND (lock_token IS NULL OR julianday(lock_until)<=julianday(?))
          AND (defer_until IS NULL OR julianday(defer_until)<=julianday(?))`,
          [retryAt,now.toISOString(),'Budget stop; skipping full checks until retry time',JSON.stringify(usage),now.toISOString(),now.toISOString()]],
        [`INSERT INTO analytics_retention_days(day,writes_reserved,actual_writes)
          SELECT ?,2,2 WHERE changes()=1 ON CONFLICT(day) DO UPDATE
          SET writes_reserved=writes_reserved+2,actual_writes=actual_writes+2`,[day]],
      ]);
    }
    return {ok:false,paused:true,status:'Daily traffic reserve / cleanup budget reached',budget,retryAt};
  }
  const token=crypto.randomUUID(), until=new Date(finalRun?deadline:now.getTime()+10*60000).toISOString();
  const runWriteLimit=finalRun?budget.available:LIMITS.perRunWrites;
  const scheduledAt=finalRun?new Date(finalScheduledTime).toISOString():null;
  const finalDeadline=finalRun?until:null;
  const savedPause=deferred>now?state.defer_until:null;
  const lock=await db.batch([
    ['INSERT OR IGNORE INTO analytics_retention_days(day) VALUES(?)',[day]],
    [`UPDATE analytics_retention_state SET lock_token=?,lock_until=?,last_check=?,usage_snapshot=?,defer_until=?,status='Checking retention'
      WHERE singleton=1 AND (lock_token IS NULL OR julianday(lock_until)<=julianday(?))
      AND blocked IS NULL AND (? IS NULL OR last_check IS NULL OR julianday(last_check)<julianday(?))
      AND (? IS NULL OR julianday(?)>julianday('now'))
      AND EXISTS (SELECT 1 FROM analytics_retention_days WHERE day=? AND writes_reserved=? AND reads_reserved=?)`,
      [token,until,now.toISOString(),JSON.stringify(usage),savedPause,now.toISOString(),
        scheduledAt,scheduledAt,finalDeadline,finalDeadline,day,ledger.writes_reserved||0,ledger.reads_reserved||0]],
    [`UPDATE analytics_retention_days SET writes_reserved=writes_reserved+20,reads_reserved=reads_reserved+4096,runs=runs+1
      WHERE day=? AND ${stateFence}`,[day,token]],
  ]);
  if (lock[1].meta.changes!==1) return {ok:false,paused:true,status:'Another cleanup won the maintenance lock'};
  let runCharged=20, deleted=0, batches=0, status='No eligible detail found',deferredUntil=savedPause;
  const progress=JSON.parse(state.progress || '{}');
  let tableIndex=Number(state.table_index || 0);
  async function saveProgress() {
    await db.run(`UPDATE analytics_retention_state SET progress=?,table_index=? WHERE singleton=1 AND ${stateFence}`,
      [JSON.stringify(progress),tableIndex,token]);
  }
  try {
    for(let iteration=0;iteration<Math.min(1,maxBatches);iteration++) {
      if (clock()-started>45000 || utcDay(clock())!==day || (finalRun && clock()>=deadline)) {status='Paused at run time/day boundary';break;}
      ledger=(await db.all('SELECT * FROM analytics_retention_days WHERE day=?',[day])).results[0];
      usage=addMaintenance(await usageReader(env,{now:clock()}));
      if (utcDay(clock())!==day || (finalRun && clock()>=deadline)) {status='Paused at run time/day boundary';break;}
      budget=retentionBudget(usage,ledger,clock(),finalRun);
      state=(await db.all('SELECT * FROM analytics_retention_state WHERE singleton=1')).results[0];
      const pending=state.pending ? JSON.parse(state.pending) : null;
      const table=pending?RETENTION_TABLES.find(t=>t.name===pending.table):RETENTION_TABLES[tableIndex%RETENTION_TABLES.length];
      if (!table) throw Error('Unknown archive manifest table');
      const columns=(await db.all(`PRAGMA table_info(${quote(table.name)})`)).results;
      const indexes=(await db.all(`PRAGMA index_list(${quote(table.name)})`)).results;
      const triggers=(await db.all(`SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name=? LIMIT 1`,[table.name])).results;
      if (!columns.length || triggers.length || columns.some(c=>/BLOB/i.test(c.type))) throw Error('Unexpected retention schema/trigger; cleanup paused');
      const allowance=Math.min(budget.available,runWriteLimit-runCharged);
      const multiplier=indexes.length+1+(table.identities?2:0);
      const batchRows=pending?pending.count:Math.min(BATCH_ROWS,Math.floor((allowance-32)/multiplier));
      const writeReservation=batchRows*multiplier+32;
      // Retain all today's archive reservations on top of reporting, too.
      if (batchRows<1 || allowance<writeReservation || budget.availableReads<READ_RESERVATION
          || ledger.archive_batches>=LIMITS.batches || ledger.archive_bytes+LIMITS.compressedBytes>LIMITS.dailyArchiveBytes
          || usage.r2.bytes+ledger.archive_bytes+LIMITS.compressedBytes>=LIMITS.storageGuard
          || usage.r2.classA+ledger.archive_batches+1>=LIMITS.classAGuard
          || usage.r2.classB+ledger.archive_batches+1>=LIMITS.classBGuard) {
        const dailyArchiveStop=ledger.archive_batches>=LIMITS.batches
          || ledger.archive_bytes+LIMITS.compressedBytes>LIMITS.dailyArchiveBytes;
        deferredUntil=dailyArchiveStop?new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1)).toISOString()
          :retentionRetryAt(budget,ledger,clock());
        status='Paused: traffic reserve or maintenance/archive cap reached';break;
      }
      const before={...db.usage};
      // Persist reservations BEFORE selecting, uploading, verifying or deleting.
      const reserved=await db.run(`UPDATE analytics_retention_days SET writes_reserved=writes_reserved+?,reads_reserved=reads_reserved+?,
        archive_batches=archive_batches+1,archive_bytes=archive_bytes+? WHERE day=? AND ${stateFence}`,
        [writeReservation,READ_RESERVATION,LIMITS.compressedBytes,day,token]);
      if (reserved.meta.changes!==1) throw Error('Maintenance lock expired');
      runCharged+=writeReservation;
      let manifest=pending, archiveBytes=0, archived=false;
      if (!manifest) {
        const cursorResult=table.cursor ? (await db.all('SELECT last_raw_event_id FROM analytics_v3_state WHERE singleton=1')).results[0] : null;
        const cursor=Number(cursorResult?.last_raw_event_id||0);
        const selection=selectionQuery(table,progress[table.name],cursor,batchRows);
        const plan=(await db.all('EXPLAIN QUERY PLAN '+selection.sql,selection.values)).results;
        // A bounded ordered primary-key walk can start with SCAN. No joins,
        // aggregate, offset or date filter can turn it into a whole-table scan.
        if (plan.some(row=>/TEMP B-TREE/i.test(row.detail))) throw Error('Unbounded retention query plan');
        const candidates=(await db.all(selection.sql,selection.values)).results;
        const selected=candidates.filter(row=>eligible(table,row,cutoff,cursor));
        if (!selected.length) {
          if (candidates.length===batchRows) progress[table.name]=keyOf(table,candidates.at(-1));
          else {delete progress[table.name];tableIndex=(tableIndex+1)%RETENTION_TABLES.length;}
          await saveProgress();
        } else {
          const document={format:'k4-analytics-retention-v1',table:table.name,createdAt:new Date().toISOString(),
            cutoff,processingCursor:cursor,columns:columns.map(c=>c.name),rows:selected,
            schema:(await db.all(`SELECT type,name,sql FROM sqlite_master WHERE tbl_name=? AND type IN ('table','index')`,[table.name])).results};
          const bytes=await compress(document);
          if (bytes.length>LIMITS.compressedBytes) throw Error('Compressed archive exceeds batch limit');
          const checksum=await sha256(bytes);
          manifest={key:`retention/${day}/${crypto.randomUUID()}.json.gz`,checksum,table:table.name,count:selected.length,
            nextProgress:keyOf(table,candidates.at(-1)),bytes:bytes.length};
          await db.run(`UPDATE analytics_retention_state SET pending=? WHERE singleton=1 AND ${stateFence}`,[JSON.stringify(manifest),token]);
          await env.ANALYTICS_ARCHIVE.put(manifest.key,bytes,{storageClass:'Standard',sha256:checksum,httpMetadata:{contentType:'application/gzip'},
            customMetadata:{sha256:checksum,table:table.name,rows:String(selected.length)}});
          archiveBytes=bytes.length;archived=true;
        }
      }
      if (manifest) {
        const stored=await env.ANALYTICS_ARCHIVE.get(manifest.key);
        if (!stored && pending) {
          await db.run(`UPDATE analytics_retention_state SET pending=NULL WHERE singleton=1 AND ${stateFence}`,[token]);
          status='Interrupted upload was absent; retry on the next check';
        } else {
          if (!stored) throw Error('Archive read-back missing; nothing deleted');
          const bytes=new Uint8Array(await stored.arrayBuffer());
          if (bytes.length>LIMITS.compressedBytes || await sha256(bytes)!==manifest.checksum)
            throw Error('Archive verification failed; nothing deleted');
          const document=await unpack(bytes);
          const liveCursor=table.cursor?Number((await db.all('SELECT last_raw_event_id FROM analytics_v3_state WHERE singleton=1')).results[0]?.last_raw_event_id||0):document.processingCursor;
          if (document.format!=='k4-analytics-retention-v1' || document.table!==table.name || document.rows?.length!==manifest.count
              || document.columns.join(',')!==columns.map(c=>c.name).join(',')
              || document.rows.some(row=>!eligible(table,row,cutoff,liveCursor)))
            throw Error('Archive manifest mismatch; nothing deleted');
          if (utcDay(clock())!==day || (finalRun && clock()>=deadline))
            throw Error('Cleanup deadline reached; archived batch retained for next check');
          const payload=JSON.stringify(document.rows), commands=[];
          if (table.identities) {
            const col=name=>columns.some(c=>c.name===name)?snapshotValue(name):'NULL';
            const visitor=col('visitor_id'),ip=col('ip'),hash=col('ip_hash'),time=col(table.date);
            commands.push([`INSERT INTO analytics_retained_identities(identity_key,visitor_id,ip,ip_hash,first_seen,last_seen)
              SELECT DISTINCT json_array(${visitor},${ip},${hash}),${visitor},${ip},${hash},${time},${time}
              FROM json_each(?) s WHERE COALESCE(${visitor},${ip},${hash},'')<>'' AND ${deletionFence}
              ON CONFLICT(identity_key) DO UPDATE SET first_seen=MIN(first_seen,excluded.first_seen),last_seen=MAX(last_seen,excluded.last_seen)`,[payload,token,day]]);
          }
          const deletion=deleteQuery(table,columns.map(c=>c.name));
          const deletePlan=(await db.all('EXPLAIN QUERY PLAN '+deletion,[payload,token,day])).results;
          if (deletePlan.some(row=>/SCAN (?:candidate|raw_events|canonical_events|image_proxy_fetch_log)\b/i.test(row.detail)))
            throw Error('Delete plan would scan history; nothing deleted');
          commands.push([deletion,[payload,token,day]]);
          commands.push([`UPDATE analytics_retention_days SET deleted_rows=deleted_rows+changes() WHERE day=? AND ${stateFence}`,[day,token]]);
          progress[table.name]=manifest.nextProgress;
          commands.push([`UPDATE analytics_retention_state SET pending=NULL,progress=?,last_success=?,size_bytes=?
            WHERE singleton=1 AND ${deletionFence}`,[JSON.stringify(progress),new Date().toISOString(),db.usage.size,token,day]]);
          const deletionIndex=table.identities?1:0;
          const outcome=await db.batch(commands);
          if(outcome.at(-1).meta.changes!==1) throw Error('Maintenance lock/day expired during deletion');
          deleted+=outcome[deletionIndex].meta.changes;batches++;
          status=`Removed ${deleted} archived old detail rows this run`;
        }
      }
      const measuredW=db.usage.writes-before.writes, measuredR=db.usage.reads-before.reads;
      if (measuredW+4>writeReservation || measuredR+16>READ_RESERVATION)
        throw Error('Measured maintenance cost exceeded reservation; operator review required');
      // Refund unused capacity only AFTER receiving complete D1 metadata. A crash
      // leaves the entire durable reservation charged, including across midnight.
      const chargedW=measuredW+4,chargedR=measuredR+16;
      await db.run(`UPDATE analytics_retention_days SET writes_reserved=writes_reserved-?,reads_reserved=reads_reserved-?,
        actual_writes=actual_writes+?,actual_reads=actual_reads+?,archive_bytes=archive_bytes-?
        WHERE day=? AND ${stateFence}`,[writeReservation-chargedW,READ_RESERVATION-chargedR,
        measuredW,measuredR,LIMITS.compressedBytes-(archived?archiveBytes:0),day,token]);
      runCharged-=writeReservation-chargedW;
    }
    return {ok:true,status,deleted,batches,budget};
  } catch(error) {
    // Credential/provider messages are sanitized upstream; never return archives
    // or token-bearing HTTP request objects to logs/admin HTML.
    status=error?.message || 'Retention failed; cleanup paused';
    if (/exceeded reservation|Missing D1 metering|Unexpected retention schema|Unbounded|Delete plan|Archive verification failed|Archive manifest mismatch/.test(status))
      await db.run(`UPDATE analytics_retention_state SET blocked=? WHERE singleton=1 AND ${stateFence}`,[status,token]);
    return {ok:false,paused:true,status,deleted,batches};
  } finally {
    await db.run(`UPDATE analytics_retention_state SET lock_token=NULL,lock_until=NULL,status=?,size_bytes=?,usage_snapshot=?,defer_until=?
      WHERE singleton=1 AND lock_token=?`,[status,db.usage.size,JSON.stringify(usage),deferredUntil,token]);
  }
}
