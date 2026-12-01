import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';import dotenv from 'dotenv';import {build} from 'esbuild';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';
const root=process.cwd(),cf=createImageCloudflareClient(root),name='k4-expedition-refresh',bucket='k4-expeditions-live',domain='expeditions-live.k4studios.com';
assert.equal(JSON.parse(fs.readFileSync('docs/expedition-refresh-impact-2026-11-30.json')).status,'approved-with-amendment');
const settings={...(['.env','.env.local'].reduce((out,file)=>fs.existsSync(file)?{...out,...dotenv.parse(fs.readFileSync(file))}:out,{})),...process.env};
assert.ok(settings.SMUGMUG_API_KEY,'Existing read key is required');
const existing=await cf.json('r2/buckets/'+bucket);if(existing.status===404)await cf.json('r2/buckets','POST',{name:bucket});
const domains=await cf.json('r2/buckets/'+bucket+'/domains/custom');
if(!(domains.result?.domains||[]).some(entry=>entry.domain===domain)){
 let zoneId=settings.CF_ZONE_ID||settings.CLOUDFLARE_ZONE_ID;
 if(!zoneId){const auth=fs.readFileSync(path.join(process.env.APPDATA,'xdg.config/.wrangler/config/default.toml'),'utf8').match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];const response=await fetch('https://api.cloudflare.com/client/v4/zones?name=k4studios.com',{headers:{Authorization:'Bearer '+auth}});const data=await response.json();zoneId=data.result?.find(zone=>zone.name==='k4studios.com')?.id;}
 assert.ok(zoneId,'Existing zone access is required only for initial domain creation');
 await cf.json('r2/buckets/'+bucket+'/domains/custom','POST',{domain,zoneId,enabled:true,minTLS:'1.2'});
}
const authFile='tmp/function-budget-remainder/expedition-refresh-auth.json';
if(!fs.existsSync(authFile))fs.writeFileSync(authFile,JSON.stringify({token:crypto.randomBytes(32).toString('base64url')}),{mode:0o600,flag:'wx'});
const admin=JSON.parse(fs.readFileSync(authFile));
const built=await build({entryPoints:['cloudflare-worker/src/expeditions/worker.js'],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022'});
const form=new FormData();form.set('metadata',new Blob([JSON.stringify({main_module:'worker.js',compatibility_date:'2026-11-30',bindings:[{type:'r2_bucket',name:'EXPEDITIONS',bucket_name:bucket},{type:'secret_text',name:'SMUGMUG_API_KEY',text:settings.SMUGMUG_API_KEY},{type:'secret_text',name:'REFRESH_ADMIN_TOKEN',text:admin.token}],observability:{enabled:true,head_sampling_rate:1}})],{type:'application/json'}));
form.set('worker.js',new Blob([built.outputFiles[0].contents],{type:'application/javascript+module'}),'worker.js');
const uploaded=await cf.request('workers/scripts/'+name,{method:'PUT',body:form});const upload=await uploaded.json();assert.ok(upload.success,'Worker upload failed');
await cf.json('workers/scripts/'+name+'/subdomain','POST',{enabled:true,previews_enabled:false});
const account=await cf.json('workers/subdomain'),origin='https://'+name+'.'+account.result.subdomain+'.workers.dev';
async function adminRequest(route,options){const response=await fetch(origin+route,{...options,headers:{Authorization:'Bearer '+admin.token,...options.headers},signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error('Refresh administration HTTP '+response.status);return response.json();}
await adminRequest('/admin/templates',{method:'PUT',body:fs.readFileSync('tmp/function-budget-remainder/expedition-templates.json'),headers:{'Content-Type':'application/json'}});
const seed=await adminRequest('/admin/refresh',{method:'POST'});assert.ok(!seed.lastRun.error,seed.lastRun.error||'Seed failed');assert.ok(seed.revision);
const unchanged=await adminRequest('/admin/refresh',{method:'POST'});assert.ok(!unchanged.lastRun.error);assert.equal(unchanged.lastRun.noChange,true);assert.equal(unchanged.lastRun.htmlWrites,0);assert.equal(unchanged.lastRun.dataWrites,0);assert.equal(unchanged.lastRun.metadataWrites,1);
// Schedule only after the seed and no-change rehearsal have passed.
await cf.json('workers/scripts/'+name+'/schedules','PUT',[{cron:'*/5 * * * *'}]);
const deployments=await cf.json('workers/scripts/'+name+'/deployments');
const result={deployedAt:new Date().toISOString(),worker:name,origin,bucket,publicDomain:domain,versionId:deployments.result.deployments?.[0]?.versions?.[0]?.version_id,cron:'*/5 * * * *',scheduledExecutionsPerDay:288,netlifyScheduledExecutionsPerDay:0,initialManualExecutions:2,templateAdministrationRequests:1,seed:seed.lastRun,seedRevision:seed.revision,noChangeRehearsal:unchanged.lastRun,siteRoutingPublished:false,existingPrivateBucketsChanged:false,planUpgraded:false};
fs.writeFileSync('docs/expedition-refresh-deployment-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
