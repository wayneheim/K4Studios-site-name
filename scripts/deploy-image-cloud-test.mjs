// Separate test-only online encoder. Deployment does not enable conversion,
// move owner credentials, change production routes, or select the cloud executor.
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {spawnSync} from 'node:child_process';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';import {namedImagePlan} from './lib/named-image-plan.mjs';import {cloudCatalogFromPlan} from './lib/image-eligibility.mjs';import {DatabaseSync} from 'node:sqlite';
const root=process.cwd(),name='k4-image-cloud-test',queue='k4-image-work-test',dir='tmp/image-migration/cloud';fs.mkdirSync(dir,{recursive:true});
const cf=createImageCloudflareClient(root),recordFile=path.join(dir,'deployment.json'),authFile=path.join(dir,'auth.json');
try{
 const existing=await cf.json('workers/scripts/'+name+'/settings');if(existing.status!==404&&!fs.existsSync(recordFile))throw Error('Test Worker ownership record missing');
 if(existing.status!==404&&fs.existsSync(recordFile)&&fs.existsSync(authFile)){
  const prior=JSON.parse(fs.readFileSync(recordFile));if(prior.origin){const status=await fetch(prior.origin+'/status',{headers:{Authorization:'Bearer '+JSON.parse(fs.readFileSync(authFile)).token},signal:AbortSignal.timeout(30000)});if(status.ok&&(await status.json()).enabled)throw Error('Cloud converter active; disable processing before deployment');}
 }
 const queues=(await cf.json('queues?per_page=100')).result;let target=queues.find(item=>item.queue_name===queue);
 if(!target)target=(await cf.json('queues','POST',{queue_name:queue})).result;
 if(!fs.existsSync(authFile))fs.writeFileSync(authFile,JSON.stringify({token:crypto.randomBytes(32).toString('hex')})+'\n',{flag:'wx',mode:0o600});
 fs.writeFileSync(recordFile,JSON.stringify({worker:name,queue,queueId:target.queue_id,createdAt:new Date().toISOString()})+'\n');
 // Wrangler 4 loads .env files even when the inherited token is cleared. Use
 // an explicit empty task file so project credentials cannot replace OAuth.
 const emptyEnv=path.resolve(dir,'empty-deploy-env.txt');fs.writeFileSync(emptyEnv,'');
 const deployEnv={...process.env};for(const key of Object.keys(deployEnv))if(key.toUpperCase()==='CLOUDFLARE_API_TOKEN')delete deployEnv[key];
 const deployed=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','deploy','--config','cloudflare-worker/wrangler.image-cloud-test.toml','--env-file',emptyEnv],{cwd:root,env:deployEnv,windowsHide:true,encoding:'utf8'});
 fs.writeFileSync(path.join(dir,'deploy.log'),(deployed.stdout||'')+'\n'+(deployed.stderr||''));
 if(deployed.error||deployed.status!==0)throw Error('Test Worker deployment did not finish');
 await cf.json('workers/scripts/'+name+'/secrets','PUT',{name:'IMAGE_CLOUD_TOKEN',text:JSON.parse(fs.readFileSync(authFile)).token,type:'secret_text'});
 const subdomain=(await cf.json('workers/subdomain')).result.subdomain,origin=`https://${name}.${subdomain}.workers.dev`;
 const token=JSON.parse(fs.readFileSync(authFile)).token;
 let healthy=false;for(let attempt=0;attempt<15;attempt++){const health=await fetch(origin+'/status',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});await health.body?.cancel();if(health.ok){healthy=true;break;}await new Promise(resolve=>setTimeout(resolve,1000));}if(!healthy)throw Error('Cloud status unavailable');
 const plan=await namedImagePlan(root),catalog=cloudCatalogFromPlan(plan),db=new DatabaseSync('tmp/image-migration/registry.sqlite',{readOnly:true});
 const rows=db.prepare('SELECT image_id,state,last_error FROM migration_images').all();db.close();
 const state={readyIds:rows.filter(row=>row.state==='ready').map(row=>row.image_id),failed:Object.fromEntries(rows.filter(row=>row.state!=='ready').map(row=>[row.image_id,row.last_error])),scanDates:{},updatedAt:new Date().toISOString()};
 const initialized=await fetch(origin+'/initialize',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({catalog,state}),signal:AbortSignal.timeout(30000)});if(![200,409].includes(initialized.status))throw Error('Cloud inventory initialization failed');await initialized.body?.cancel();
 const statusResponse=await fetch(origin+'/status',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});if(!statusResponse.ok)throw Error('Cloud status unavailable');const status=await statusResponse.json();if(status.enabled)throw Error('Expected disabled conversion during preparation');
 const deployment=(await cf.json('workers/scripts/'+name+'/deployments')).result;
 const result={deployedAt:new Date().toISOString(),worker:name,origin,queue,queueId:target.queue_id,versions:deployment.deployments?.[0]?.versions,conversionEnabled:status.enabled,ownerCredentialsPresent:status.ownerConnected,productionChanged:false,monthlyTransformCap:4500,queueDispatchCapPerDay:1000};
 fs.writeFileSync(recordFile,JSON.stringify(result,null,2)+'\n');fs.writeFileSync('docs/image-cloud-test-deployment-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}catch(error){console.error(/^(Test Worker ownership|Test Worker deployment|Cloud inventory initialization|Cloud status|Expected disabled)/.test(error.message)?error.message:'Cloud test setup failed; credentials and provider responses suppressed.');process.exitCode=1;}
