// Update only existing refresh Worker code; preserve its scheduled trigger.
// Deliberately does not call refresh/templates administration or publish Netlify.
import fs from 'node:fs';import assert from 'node:assert/strict';import dotenv from 'dotenv';import {build} from 'esbuild';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';
const cf=createImageCloudflareClient(process.cwd()),settings=dotenv.parse(fs.readFileSync('.env.local')),admin=JSON.parse(fs.readFileSync('tmp/function-budget-remainder/expedition-refresh-auth.json'));
assert.ok(settings.SMUGMUG_API_KEY&&admin.token);
const built=await build({entryPoints:['cloudflare-worker/src/expeditions/worker.js'],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022'});
const form=new FormData();form.set('metadata',new Blob([JSON.stringify({main_module:'worker.js',compatibility_date:'2026-11-30',bindings:[{type:'r2_bucket',name:'EXPEDITIONS',bucket_name:'k4-expeditions-live'},{type:'secret_text',name:'SMUGMUG_API_KEY',text:settings.SMUGMUG_API_KEY},{type:'secret_text',name:'REFRESH_ADMIN_TOKEN',text:admin.token}],observability:{enabled:true,head_sampling_rate:1}})],{type:'application/json'}));
form.set('worker.js',new Blob([built.outputFiles[0].contents],{type:'application/javascript+module'}),'worker.js');
const response=await cf.request('workers/scripts/k4-expedition-refresh',{method:'PUT',body:form}),uploaded=await response.json();assert.ok(uploaded.success);
const versions=await cf.json('workers/scripts/k4-expedition-refresh/deployments'),schedules=await cf.json('workers/scripts/k4-expedition-refresh/schedules');
const result={deployedAt:new Date().toISOString(),versionId:versions.result.deployments?.[0]?.versions?.[0]?.version_id,reason:'Use five-minute clock slots so dispatch jitter cannot skip active-gallery checks',schedules:schedules.result,netlifyPublished:false,manualRefreshTriggered:false,templatesRewritten:false};
fs.writeFileSync('docs/expedition-scheduler-fix-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
