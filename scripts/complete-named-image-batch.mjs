// Independent completion watcher. No AI calls, builds, deploys or live activation.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';
import {getToken} from '../node_modules/netlify-cli/dist/utils/command-helpers.js';
const read = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const root=process.cwd(), dir=path.join(root,'tmp/image-migration');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const result={startedAt:new Date().toISOString(),productionChanged:false,cloudflareTransforms:0};
try {
 while(true){
  let run;
  try{run=read(path.join(dir,'overnight-run.json'));}catch{await sleep(15000);continue;}
  let alive=false;try{process.kill(run.workerPid,0);alive=true;}catch{}
  if(run.state!=='running'||!alive){result.run=run;break;}
  await sleep(20000);
 }
 const exported=spawnSync(process.execPath,['scripts/export-image-delivery-ready.mjs'],{cwd:root,windowsHide:true,encoding:'utf8'});
 assert.equal(exported.status,0,'Readiness export failed');
 const readiness=read('src/data/imageDeliveryReady.json');assert.equal(readiness.enabled,false);assert.equal(readiness.acquisitionEnabled,false);
 const db=new DatabaseSync(path.join(dir,'registry.sqlite'),{readOnly:true});
 try{
  const rows=db.prepare('SELECT image_id,galleries,state,assets,last_error FROM migration_images').all();
  result.states=Object.fromEntries(['ready','failed','queued','running'].map(state=>[state,rows.filter(row=>row.state===state).length]));
  result.total=rows.length;result.exportedReadyImages=Object.keys(readiness.images).length;
  for(const row of rows.filter(row=>row.state==='ready')){
   const assets=JSON.parse(row.assets);
   for(const slot of ['s','m','l','xl','x2']){
    const a=assets[slot];assert.ok(a&&/^[a-f0-9]{64}$/.test(a.sha256)&&a.width>0&&a.height>0&&a.bytes>0&&a.watermarked===false,row.image_id+' complete generation with no API watermark flag');
    assert.match(a.key,new RegExp('^'+(['s','m'].includes(slot)?'webp':'display')+'/'+row.image_id+'/[a-f0-9]{32}/webp-s60-m50-v1/'+slot+'\\.'+(['s','m'].includes(slot)?'webp':'jpg')+'$'));
    if(['s','m'].includes(slot))assert.equal(a.quality,slot==='s'?60:50);
   }
  }
  result.assetMetadataVerified=true;
  result.exceptions=rows.filter(row=>row.state!=='ready').map(row=>({imageId:row.image_id,state:row.state,reason:row.last_error,galleries:JSON.parse(row.galleries)}));
  const sample=rows.filter(row=>row.state==='ready').at(-1);
  if(sample){
   result.hostedImages=[];
   for(const [slot,format] of [['m','webp'],['l','jpg']]){
    const response=await fetch(`https://k4-image-preview.wayneheim.workers.dev/img/${sample.image_id}/${slot}.${format}?__k4delivery=r2-20261129`,{signal:AbortSignal.timeout(45000)});
    await response.body?.cancel();
    assert.equal(response.status,200);assert.equal(response.headers.get('x-k4-image-source'),'r2');
    result.hostedImages.push({imageId:sample.image_id,slot,status:response.status,source:'r2',contentType:response.headers.get('content-type')});
   }
  }
 }finally{db.close();}
 if(fs.existsSync('docs/image-overnight-hosted-2026-11-30.json')){
  const hosted=read('docs/image-overnight-hosted-2026-11-30.json'),jobId=hosted.scanJob?.id;
  if(jobId){
   result.testScan={id:jobId,state:'not-imported'};
   const manager=new DatabaseSync(path.join(dir,'manager.sqlite'),{readOnly:true});
   try{
    for(let attempt=0;attempt<60;attempt++){
     const record=manager.prepare('SELECT value FROM manager_objects WHERE key=?').get('manager/jobs/'+jobId+'.json');
     if(record){result.testScan=JSON.parse(record.value);if(['completed','failed'].includes(result.testScan.state))break;}
     await sleep(2000);
    }
   }finally{manager.close();}
  }
 }
 const cf=createImageCloudflareClient(root);
 try{result.accountStorage=(await cf.json('r2/metrics')).result;}catch{result.accountStorageVerification='unavailable';}
 const [token]=await getToken();
 const site=await fetch('https://api.netlify.com/api/v1/sites/0849dde2-1b6e-4016-b0f4-1d609f1b8283',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});
 assert.ok(site.ok);const body=await site.json();
 result.productionDeployId=body.published_deploy?.id;assert.equal(result.productionDeployId,'6b0d19e4b36a46869ae6a181');
 result.state=result.states.failed||result.states.queued||result.states.running||(result.testScan&&result.testScan.state!=='completed')?'needs-review':'complete';
}catch{result.state='needs-review';result.verificationError='Completion verification could not finish; review local batch logs. Credentials and provider responses suppressed.';}
result.completedAt=new Date().toISOString();
fs.writeFileSync('docs/image-overnight-result-2026-11-30.json',JSON.stringify(result,null,2)+'\n');
const reasons={};for(const exception of result.exceptions||[])reasons[exception.reason||exception.state]=(reasons[exception.reason||exception.state]||0)+1;
fs.writeFileSync('docs/image-overnight-results-2026-11-30.md',[
 '# Overnight image results — November 30, 2026','',
 `Result: **${result.state}**. Report written ${result.completedAt}.`, '',
 `${result.states?.ready??'Unknown'} of ${result.total??'unknown'} images are ready. ${result.states?.failed??'Unknown'} are held; ${(result.states?.queued||0)+(result.states?.running||0)} remain unfinished.`, '',
 ...Object.entries(reasons).map(([reason,count])=>`- ${count}: ${reason}`), '',
 `Selected-gallery scan: ${result.testScan?.state||'not recorded'}${result.testScan?.result?' — '+result.testScan.result:''}.`, '',
 result.verificationError||'Completed-generation metadata and a hosted image sample were verified. The Netlify production deploy remained unchanged.', '',
 'S/M use local WebP quality 60/50; L/XL/X2 remain JPEG. Originals were not acquired. Production activation remains disabled.', '',
 'See [the full counts and exception list](image-overnight-result-2026-11-30.json) and [the operating review](image-overnight-review-2026-11-30.md).','',
].join('\n'));
console.log(JSON.stringify({state:result.state,states:result.states,productionChanged:false,report:'docs/image-overnight-result-2026-11-30.json'}));
