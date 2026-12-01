import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {readTokenFromKeychain} from '../node_modules/netlify-cli/node_modules/@netlify/dev-utils/dist/main.js';
import {buildFunctionLogsUrl} from '../node_modules/netlify-cli/dist/commands/logs/log-api.js';
const deployment=JSON.parse(fs.readFileSync('docs/static-functions-deployment-2026-11-30.json'));
const config=JSON.parse(fs.readFileSync(path.join(process.env.APPDATA,'netlify/Config/config.json')));
const saved=await readTokenFromKeychain(config.userId),token=process.env.NETLIFY_AUTH_TOKEN||(saved.status==='found'?saved.token:config.users?.[config.userId]?.auth?.token);
assert.ok(token);
const headers={Authorization:'Bearer '+token};
const from=Date.parse(deployment.deployedAt),to=Date.now();let cursor,pages=0;const logs=[];
do{
 const url=new URL(buildFunctionLogsUrl({siteId:deployment.site_id,functionName:'ssr'}));
 url.searchParams.set('from',String(from));url.searchParams.set('to',String(to));if(cursor)url.searchParams.set('cursor',cursor);
 const r=await fetch(url,{headers,signal:AbortSignal.timeout(20000)});assert.ok(r.ok,'Log API status '+r.status);
 const data=await r.json();logs.push(...(data.logs||[]));cursor=data.next;pages++;
}while(cursor&&pages<10);
const rendered=logs.filter(row=>String(row.message||'').includes('Cleaned HTML on '));
const retired=rendered.filter(row=>/\/internal\/merchant-sketch\/|\/Other\/Expeditions(?:\/|\s|$)|\/all(?:\?|\/themes\/|\s|$)/.test(row.message));
const result={checkedAt:new Date().toISOString(),deployment:deployment.deploy_id,from:new Date(from).toISOString(),to:new Date(to).toISOString(),pages,truncated:!!cursor,ssrLogEntries:logs.length,ssrReports:logs.filter(row=>row.type==='report').length,renderedPathLogEntries:rendered.length,convertedRouteRenderLogEntries:retired.length,limitation:'Provider logs can lag; this short observed window supplements physical-file, dynamic-route-manifest and hosted response checks.'};
fs.writeFileSync('docs/static-functions-postdeploy-logs-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
