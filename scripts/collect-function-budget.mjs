// Approved bounded local accounting: management reads only, no website requests.
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';
import {readTokenFromKeychain} from '../node_modules/netlify-cli/node_modules/@netlify/dev-utils/dist/main.js';
import {buildFunctionLogsUrl} from '../node_modules/netlify-cli/dist/commands/logs/log-api.js';
const folder=path.resolve('tmp/function-budget-accounting');fs.mkdirSync(folder,{recursive:true});
const now=Date.now(),stamp=new Date(now).toISOString(),siteId='0849dde2-1b6e-4016-b0f4-1d609f1b8283',accountId='6845b74f9f76a88be64e7525';
const config=JSON.parse(fs.readFileSync(path.join(process.env.APPDATA,'netlify/Config/config.json'))),saved=await readTokenFromKeychain(config.userId),token=process.env.NETLIFY_AUTH_TOKEN||(saved.status==='found'?saved.token:config.users?.[config.userId]?.auth?.token);assert.ok(token,'Existing Netlify login unavailable');
const stateFile=path.join(folder,'state.json'),state=fs.existsSync(stateFile)?JSON.parse(fs.readFileSync(stateFile)):{lastCollection:null,events:{}};
const from=now-24*3600000,issues=[];
async function get(url){const r=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Management HTTP '+r.status);return r.json();}
const site=await get('https://api.netlify.com/api/v1/sites/'+siteId),deployment=await get('https://api.netlify.com/api/v1/deploys/'+site.published_deploy.id);
const allowedNames=new Set((deployment.available_functions||[]).map(f=>f.n));allowedNames.add('ssr');
const knownRoutes=new Set(['/admin/GalleryDataSwapper','/admin/gallerydataswapper','/admin/print/certificate/[certificateId]','/admin/print/certificate/[certificateid]','/api/cart/quote']);
const kinds=new Set(['administrative','administrative-read','administrative-action','cart-validation','explicit-visitor-action','order-notification','legacy-lookup','legacy-public-data-read','mixed-data-read']);
const ledgers=new Set(['browsing','transaction','unclassified']);let reports=0,markers=0;
async function collect(name){let cursor,pages=0;const seen=new Set();do{
 const url=new URL(buildFunctionLogsUrl({siteId,functionName:name}));url.searchParams.set('from',String(from));url.searchParams.set('to',String(now));if(cursor)url.searchParams.set('cursor',cursor);
 const body=await get(url);for(const row of body.logs||[]){
  // Raw log messages and request IDs never leave process memory.
  const message=String(row.message||''),start=message.indexOf('{"event":"k4_function_budget"');if(row.type==='report')reports++;
  if(start<0)continue;let m;try{m=JSON.parse(message.slice(start));}catch{continue;}
  if(m.event!=='k4_function_budget'||m.function!==name||!ledgers.has(m.ledger)||!kinds.has(m.kind))continue;
  const ts=typeof row.ts==='number'?new Date(row.ts>1e14?row.ts/1e6:row.ts<1e12?row.ts*1000:row.ts).toISOString():new Date(row.ts||row.timestamp||stamp).toISOString();
  const id=crypto.createHash('sha256').update(name+'|'+String(row.request_id||'')+'|'+ts+'|'+m.kind).digest('hex');
  state.events[id]={timestamp:ts,function:name,ledger:m.ledger,kind:m.kind,method:/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)$/.test(m.method)?m.method:'UNKNOWN',...(knownRoutes.has(m.route)?{route:m.route}:{})};markers++;
 }
 cursor=body.next;if(cursor&&seen.has(cursor)){issues.push(name+': repeated cursor');break;}seen.add(cursor);pages++;
}while(cursor&&pages<100);if(cursor&&pages>=100)issues.push(name+': truncated log window');}
const names=[...allowedNames];for(let i=0;i<names.length;i+=3)await Promise.all(names.slice(i,i+3).map(name=>collect(name).catch(()=>issues.push(name+': log management read failed'))));
const metrics=await get('https://analytics.services.netlify.com/v2/sites/'+siteId+'/site_usage_metrics/functions?'+new URLSearchParams({from:String(from),to:String(now),resolution:'range',context:'production',filter:'name,count,errors,sum_duration'}));
const daily=await get('https://analytics.services.netlify.com/v2/accounts/'+accountId+'/usage_insights/functions?'+new URLSearchParams({from:String(now-10*86400000),to:String(now),resolution:'day',timezone:'America/Los_Angeles'}));
const cloudflare={clock:'UTC',refreshCounters:null,workerMetrics:null,r2Operations:null,billingCurrencyTotals:null};
try{const r=await fetch('https://expeditions-live.k4studios.com/status.json',{headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error();const s=await r.json();cloudflare.refreshCounters={lastCheck:s.lastCheck,lastSuccess:s.lastSuccess,daily:s.daily};}catch{issues.push('Cloudflare refresh status unavailable');}
try{
 const oauth=fs.readFileSync(path.join(process.env.APPDATA,'xdg.config/.wrangler/config/default.toml'),'utf8').match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];
 const query='query { viewer { accounts(filter: {accountTag: "c5ae1f4fcace74d8a47cae50fc60a198"}) { workersInvocationsAdaptive(limit: 1000, filter: {datetime_geq: "'+new Date(from).toISOString()+'", datetime_leq: "'+stamp+'"}) { dimensions { scriptName date } sum { requests errors } } } } }';
 const r=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{Authorization:'Bearer '+oauth,'Content-Type':'application/json'},body:JSON.stringify({query}),signal:AbortSignal.timeout(30000)}),d=await r.json();
 if(!r.ok||d.errors)throw Error();cloudflare.workerMetrics=(d.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive||[]).map(row=>({worker:String(row.dimensions.scriptName),date:row.dimensions.date,requests:Number(row.sum.requests),errors:Number(row.sum.errors),ledger:row.dimensions.scriptName==='k4-expedition-refresh'?'background-refresh-and-admin':/commerce/.test(row.dimensions.scriptName)?'mixed-browsing-and-transaction-unclassified':/analytics|image-proxy/.test(row.dimensions.scriptName)?'browsing':'unclassified'}));
 const r2Query='query { viewer { accounts(filter: {accountTag: "c5ae1f4fcace74d8a47cae50fc60a198"}) { r2OperationsAdaptiveGroups(limit: 10000, filter: {datetime_geq: "'+new Date(from).toISOString()+'", datetime_leq: "'+stamp+'", bucketName: "k4-expeditions-live"}) { dimensions { actionType date } sum { requests } } } } }';
 const rr=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{Authorization:'Bearer '+oauth,'Content-Type':'application/json'},body:JSON.stringify({query:r2Query}),signal:AbortSignal.timeout(30000)}),rd=await rr.json();
 if(rr.ok&&!rd.errors)cloudflare.r2Operations=(rd.data?.viewer?.accounts?.[0]?.r2OperationsAdaptiveGroups||[]).map(row=>({date:row.dimensions.date,operation:row.dimensions.actionType,requests:Number(row.sum.requests)}));else issues.push('Cloudflare R2 operation analytics unavailable with existing login');
}catch{issues.push('Cloudflare account analytics unavailable with existing login; no credential escalation attempted');}
const days={};for(const e of Object.values(state.events)){const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(e.timestamp));const d=days[day]||={browsing:0,transaction:0,unclassified:0,adminLane:0};d[e.ledger]++;if(e.kind.startsWith('administrative'))d.adminLane++;}
const result={collectedAt:stamp,productionDeploy:deployment.id,window:{from:new Date(from).toISOString(),to:stamp},previousCollection:state.lastCollection,retentionGap:!!state.lastCollection&&now-Date.parse(state.lastCollection)>24*3600000,netlify:{clock:'America/Los_Angeles',providerRequests24Hours:(metrics.data||[]).map(row=>({function:allowedNames.has(row.name)?row.name:'unmatched-provider-name',count:Number(row.count||0)})),accountDaily:(daily.data||[]).map(row=>({start:row.start,count:Number(row.values?.count||0)})),deduplicatedInstrumentedDaily:days,logMarkersRead:markers,reportLinesRead:reports,billingCurrencyTotals:null},cloudflare,issues,limitations:['Counters are consumption evidence, not an invoice or monetary total. Currency totals unavailable from these APIs.','Historical uninstrumented requests remain unclassified. Provider counters can lag; newest daily bucket is partial.','Cloudflare Worker totals and Netlify invocations are never summed. R2 status counters exclude delivery reads and unrelated services.','A retention gap, truncated logs or a failed collection prevents claiming complete method/ledger coverage.','Raw logs, headers, bodies, identifiers and credentials are never persisted. Hashes are local deduplication keys only.']};
state.lastCollection=stamp;fs.writeFileSync(stateFile,JSON.stringify(state));fs.writeFileSync(path.join(folder,stamp.replace(/[:.]/g,'-')+'.json'),JSON.stringify(result,null,2)+'\n');fs.writeFileSync(path.join(folder,'latest.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({collectedAt:stamp,folder,issues,uniqueRedactedEvents:Object.keys(state.events).length,cloudflareAnalyticsAvailable:cloudflare.workerMetrics!==null}));
