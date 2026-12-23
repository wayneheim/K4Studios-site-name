const API = 'https://api.cloudflare.com/client/v4/graphql';
export const RETENTION_LIMITS = Object.freeze({
  writes: 100000, reads: 5000000, maintenanceReads: 250000,
  batches: 144, compressedBytes: 1048576, dailyArchiveBytes: 4 * 1048576,
  storageGuard: 8_000_000_000, classAGuard: 800000, classBGuard: 8000000,
  workerGuard: 80000, perRunWrites: 3000,
});
const FINAL_WRITE_RESERVE = 5000;

function number(value) {
  if (!Number.isFinite(value) || value < 0) throw Error('Invalid usage data; cleanup paused');
  return value;
}

export function retentionBudget(usage, ledger, now = new Date(), finalRun = false) {
  const limits = RETENTION_LIMITS;
  const age=now-new Date(usage?.checkedAt);
  if (!usage || !Number.isFinite(age) || age > 5 * 60000 || age < -30000)
    throw Error('Usage verification expired; cleanup paused');
  const today = now.toISOString().slice(0, 10);
  // A complete 14-day account-wide sample, including high-usage days. Never
  // silently exclude an incident or assume missing days had zero usage.
  const history = [];
  for (let offset = 14; offset >= 1; offset--) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset)).toISOString().slice(0, 10);
    const row = usage.days.find(item => item.day === day);
    if (!row) throw Error('Incomplete 14-day account baseline; cleanup paused');
    history.push({day, writes: Math.max(0, number(row.writes) - (usage.maintenanceByDay?.[day] || 0))});
  }
  const average = Math.ceil(history.reduce((sum, row) => sum + row.writes, 0) / history.length);
  const unused = Math.max(0, limits.writes - average);
  const cap = Math.floor(unused * .75), reserve = Math.ceil(unused * .25);
  const writes = number(usage.days.find(row => row.day === today)?.writes ?? NaN);
  const reads = number(usage.days.find(row => row.day === today)?.reads ?? NaN);
  const spent = number(ledger.writes_reserved || 0), readSpent = number(ledger.reads_reserved || 0);
  // Keep ALL today's reservations on top of the provider total. This deliberately
  // double-counts reported cleanup rather than trusting lagging analytics.
  const hour = now.getUTCHours() + 1;
  const headroom = limits.writes - writes - spent;
  const available = Math.max(0, Math.min(limits.perRunWrites, finalRun
    ? Math.floor(Math.max(0, headroom - FINAL_WRITE_RESERVE) * .95)
    : Math.min(cap - spent, Math.floor(cap * hour / 24) - spent, headroom - reserve)));
  const availableReads = Math.max(0, Math.min(limits.maintenanceReads - readSpent,
    limits.reads - reads - readSpent - 1000000));
  const r2 = usage.r2;
  if (!r2 || number(r2.bytes) >= limits.storageGuard || number(r2.classA) >= limits.classAGuard
      || number(r2.classB) >= limits.classBGuard)
    throw Error('Archive free-tier headroom is low or unknown; cleanup paused');
  if (number(usage.workerRequests) >= limits.workerGuard)
    throw Error('Worker request reserve reached; cleanup paused');
  return {average, cap, reserve, available, availableReads, accountWrites: writes,
    accountReads: reads, history, conservativeLagAccounting: true};
}

export async function readRetentionUsage(env, {now = new Date(), fetcher = fetch, timeoutMs = 15000} = {}) {
  if (!env.RETENTION_USAGE_TOKEN || !/^[a-f0-9]{32}$/i.test(env.RETENTION_ACCOUNT_ID || ''))
    throw Error('Missing scoped Account Analytics Read credential; cleanup paused');
  const today = now.toISOString().slice(0, 10), from = new Date(now - 14 * 86400000).toISOString().slice(0, 10);
  const query = `query { viewer { accounts(filter:{accountTag:"${env.RETENTION_ACCOUNT_ID}"}) {
    d1AnalyticsAdaptiveGroups(limit:64,filter:{datetime_geq:"${from}T00:00:00Z",datetime_lt:"${now.toISOString()}"}) { dimensions { date } sum { rowsRead rowsWritten } }
    workersInvocationsAdaptive(limit:1,filter:{datetime_geq:"${today}T00:00:00Z",datetime_lt:"${now.toISOString()}"}) { sum { requests } }
    r2StorageAdaptiveGroups(limit:1000,filter:{datetime_geq:"${today.slice(0,7)}-01T00:00:00Z",datetime_lt:"${now.toISOString()}"}) { dimensions { date bucketName storageClass } max { payloadSize metadataSize } }
    r2OperationsAdaptiveGroups(limit:1000,filter:{datetime_geq:"${today.slice(0,7)}-01T00:00:00Z",datetime_lt:"${now.toISOString()}"}) { dimensions { actionType storageClass } sum { requests } }
  } } }`;
  let response, json;
  try {
    response = await fetcher(API, {method: 'POST', headers: {
      Authorization: `Bearer ${env.RETENTION_USAGE_TOKEN}`, 'Content-Type': 'application/json',
    }, body: JSON.stringify({query}), signal: AbortSignal.timeout(timeoutMs)});
    json = await response.json();
  } catch { throw Error('Usage service unavailable; cleanup paused'); }
  const account = json.data?.viewer?.accounts?.[0];
  if (!response.ok || json.errors?.length || !account) throw Error('Usage service rejected the read-only query; cleanup paused');
  const d1 = account.d1AnalyticsAdaptiveGroups, storage = account.r2StorageAdaptiveGroups,
    operations = account.r2OperationsAdaptiveGroups, workers = account.workersInvocationsAdaptive;
  if (!Array.isArray(d1) || !Array.isArray(storage) || !Array.isArray(operations) || !workers?.length
      || d1.length >= 64 || storage.length >= 1000 || operations.length >= 1000 || !storage.length || !operations.length)
    throw Error('Incomplete account usage response; cleanup paused');
  let bytes = 0, classA = 0, classB = 0;
  const storageDays={};
  for (const row of storage) {
    // IA storage is already charged separately; it cannot host this archive.
    if (row.dimensions.storageClass === 'Standard') {
      const day=row.dimensions.date;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))throw Error('Incomplete archive storage history; cleanup paused');
      storageDays[day]=(storageDays[day]||0)+number(row.max.payloadSize)+number(row.max.metadataSize);
    }
  }
  // A month-wide daily high-water guard also protects the GB-month allowance;
  // today's smaller bucket size must not hide an earlier expensive storage peak.
  if(!Object.keys(storageDays).length)throw Error('Archive storage history unavailable; cleanup paused');
  bytes=Math.max(...Object.values(storageDays));
  for (const row of operations) {
    const count = number(row.sum.requests), action = row.dimensions.actionType;
    if (/^(DeleteObject|DeleteBucket|AbortMultipartUpload)$/.test(action)) continue;
    if (/^(GetObject|HeadObject|HeadBucket|UsageSummary|GetBucketEncryption|GetBucketLocation|GetBucketCors|GetBucketLifecycleConfiguration)$/.test(action))
      classB += count;
    else classA += count;
  }
  return {checkedAt: now.toISOString(), days: d1.map(row => ({day:row.dimensions.date,
    writes:number(row.sum.rowsWritten), reads:number(row.sum.rowsRead)})),
    r2: {bytes, classA, classB}, workerRequests: number(workers[0].sum.requests)};
}
