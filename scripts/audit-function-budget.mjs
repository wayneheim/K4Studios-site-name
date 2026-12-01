import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {readTokenFromKeychain} from '../node_modules/netlify-cli/node_modules/@netlify/dev-utils/dist/main.js';
const config=JSON.parse(fs.readFileSync(path.join(process.env.APPDATA,'netlify/Config/config.json')));
const saved=await readTokenFromKeychain(config.userId),token=process.env.NETLIFY_AUTH_TOKEN||(saved.status==='found'?saved.token:config.users?.[config.userId]?.auth?.token);assert.ok(token);
const headers={Authorization:'Bearer '+token},siteId='0849dde2-1b6e-4016-b0f4-1d609f1b8283',accountId='6845b74f9f76a88be64e7525';
async function get(url){const r=await fetch(url,{headers,signal:AbortSignal.timeout(30000)});assert.ok(r.ok,'Management status '+r.status);return r.json();}
const to=Date.now(),from=to-86400000;
const [site,counts,daily]=await Promise.all([
 get('https://api.netlify.com/api/v1/sites/'+siteId),
 get('https://analytics.services.netlify.com/v2/sites/'+siteId+'/site_usage_metrics/functions?'+new URLSearchParams({from:String(from),to:String(to),resolution:'range',context:'production',filter:'name,count,errors,sum_duration'})),
 get('https://analytics.services.netlify.com/v2/accounts/'+accountId+'/usage_insights/functions?'+new URLSearchParams({from:String(to-8*86400000),to:String(to),resolution:'day',timezone:'America/Los_Angeles'})),
]);
const deployed=await get('https://api.netlify.com/api/v1/deploys/'+site.published_deploy.id);
const byName=new Map((counts.data||[]).map(row=>[row.name,row]));
const functions=(deployed.available_functions||[]).map(fn=>({name:fn.n,observedRequests24Hours:byName.get(fn.n)?.count||0,classification:fn.n==='ssr'?'Mixed historical SSR; must not assign all calls to transactions':fn.n==='pricingConfig'?'Historical public reads plus possible admin writes':/^(seriesRegistry|engrainedData|editionState|contentClassificationRegistry)$/.test(fn.n)?'Public/admin data reads and writes; method split requires logs':/^(image-like|share-notify|pdf-download)$/.test(fn.n)?'Explicit visitor actions':'Administrative or transaction endpoint; verify method and purpose',dailyBudgetStatus:'Observed baseline only; not a hard limit or seven-day forecast'}));
const result={checkedAt:new Date().toISOString(),from:new Date(from).toISOString(),to:new Date(to).toISOString(),productionDeploy:deployed.id,functions,unmatchedMetricNames:(counts.data||[]).filter(row=>!functions.some(fn=>fn.name===row.name)).map(row=>({name:row.name,count:row.count})),accountDaily:(daily.data||[]).map(row=>({start:row.start,count:row.values?.count})),limitations:['Most recent daily bucket may be partial.','Range API counters can lag and may retain hourly granularity.','Function counts do not reveal HTTP method or distinguish every browsing call from a transaction; mixed consumption stays unclassified.','This is not seven complete post-release days.']};
fs.writeFileSync('docs/function-budget-baseline-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
