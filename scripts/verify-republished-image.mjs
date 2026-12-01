// A real user-requested republish check through the existing test controls.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {api} from './inspect-smugmug-owner.mjs';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';
const id='i-rTwWXgw',origin='https://image-r2-test-20261130--k4studios.netlify.app';
const store=createImageCloudflareClient(process.cwd()).objects('k4-images');
const readPointer=async()=>JSON.parse((await store.get('registry/'+id+'.json')).toString());
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const report={startedAt:new Date().toISOString(),imageId:id,origin,productionR2Changed:false};
async function image(slot,format,etag){
 const response=await fetch(`${origin}/img/${id}/${slot}.${format}?__k4delivery=r2-20261129`,{headers:etag?{'If-None-Match':etag}:{},signal:AbortSignal.timeout(45000)});
 const bytes=Buffer.from(await response.arrayBuffer());
 return {status:response.status,type:response.headers.get('content-type'),etag:response.headers.get('etag'),revision:response.headers.get('x-k4-revision'),source:response.headers.get('x-k4-image-source'),cache:response.headers.get('x-k4-r2-cache'),browserCache:response.headers.get('cache-control'),sha256:response.status===200?hash(bytes):null,bytes:bytes.length};
}
try{
 const before=await readPointer();report.before={source:{checksum:before.source.checksum,serial:before.source.serial,lastUpdated:before.source.lastUpdated},assets:before.active.assets};
 const current=(await api('/api/v2/image/'+id.slice(2),true,{_filter:'ImageKey,ArchivedMD5,Serial,LastUpdated'})).body.Response.Image;
 report.smugmug={checksum:current.ArchivedMD5,serial:current.Serial,lastUpdated:current.LastUpdated};
 assert.ok(current.ArchivedMD5!==before.source.checksum||current.Serial!==before.source.serial,'SmugMug has not exposed a different revision yet');
 report.beforeResponses={webp:await image('m','webp'),large:await image('l','jpg'),jpeg:await image('m','jpg')};
 assert.equal(report.beforeResponses.webp.status,200);assert.equal(report.beforeResponses.webp.source,'r2');
 report.oldWebpRevalidated=await image('m','webp',report.beforeResponses.webp.etag);assert.equal(report.oldWebpRevalidated.status,304);
 const auth=JSON.parse(fs.readFileSync('tmp/image-migration/preview-admin-auth.json'));
 const authorization='Basic '+Buffer.from(auth.username+':'+auth.password).toString('base64');
 const gallery=before.galleries.find(value=>value.startsWith('Galleries/'));assert.ok(gallery);
 const response=await fetch(origin+'/__k4stats/images/scan',{method:'POST',headers:{Authorization:authorization,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({gallery}),signal:AbortSignal.timeout(30000)});
 assert.equal(response.status,202);const job=(await response.json()).job;report.job={id:job.id,gallery,state:'queued'};
 fs.writeFileSync('docs/image-republish-check-2026-11-30.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({imageId:id,before:report.before.source,smugmug:report.smugmug,jobId:job.id,state:'scan queued'}));
 let completed=false;
 for(let attempt=0;attempt<60;attempt++){
  await new Promise(resolve=>setTimeout(resolve,10000));
  const summaryResponse=await fetch(origin+'/__k4stats/images/summary',{headers:{Authorization:authorization},signal:AbortSignal.timeout(30000)});assert.equal(summaryResponse.status,200);
  const found=(await summaryResponse.json()).jobs.find(item=>item.id===job.id);
  if(found){report.job={...report.job,state:found.state,result:found.result,error:found.error};}
  if(found?.state==='completed'){completed=true;break;}
  if(found?.state==='failed')throw Error('Selected gallery scan failed; inspect safe job error in the report');
 }
 assert.ok(completed,'Scan still pending after ten minutes');
 const after=await readPointer();report.after={source:{checksum:after.source.checksum,serial:after.source.serial,lastUpdated:after.source.lastUpdated},assets:after.active.assets};
 assert.equal(after.source.checksum,current.ArchivedMD5);assert.equal(after.source.serial,current.Serial);assert.equal(after.active.serial,current.Serial);assert.equal(after.active.checksum,current.ArchivedMD5);
 assert.ok(['s','m','l','xl','x2'].every(slot=>after.active.assets[slot]?.sha256));
 report.afterResponses={webp:await image('m','webp',report.beforeResponses.webp.etag),large:await image('l','jpg',report.beforeResponses.large.etag),jpeg:await image('m','jpg')};
 for(const [kind,slot] of [['webp','m'],['large','l']]){
  const changed=before.active.assets[slot].sha256!==after.active.assets[slot].sha256;
  const served=report.afterResponses[kind];assert.equal(served.status,changed?200:304);assert.equal(served.revision,`${current.ArchivedMD5}-r${current.Serial}`);
  if(changed)assert.equal(served.sha256,after.active.assets[slot].sha256);
  assert.match(served.browserCache,/max-age=0/);
 }
 report.newWebpRevalidated=await image('m','webp',report.afterResponses.webp.etag);assert.equal(report.newWebpRevalidated.status,304);
 assert.equal(report.afterResponses.jpeg.status,200);assert.equal(report.afterResponses.jpeg.type,'image/jpeg');assert.equal(report.afterResponses.jpeg.revision,`${current.ArchivedMD5}-r${current.Serial}`);
 const source=new URL(after.source.urls.m);assert.equal(source.protocol,'https:');assert.ok(source.hostname.endsWith('.smugmug.com'));assert.ok(source.pathname.includes('/'+id+'/'));assert.ok(!source.pathname.includes('/O/'));
 const expected=await fetch(source,{headers:{Accept:'image/jpeg','Cache-Control':'no-cache'},signal:AbortSignal.timeout(45000)});assert.equal(expected.status,200);
 const freshJpeg=Buffer.from(await expected.arrayBuffer());assert.equal(hash(freshJpeg),report.afterResponses.jpeg.sha256,'JPEG endpoint must match the current SmugMug display derivative');
 report.currentJpegMatchesSmugmug=true;report.passed=true;
}catch(error){report.passed=false;report.error=/^(SmugMug has not exposed|Scan still pending|Selected gallery scan failed)/.test(error.message)?error.message:'Verification did not pass; review the recorded safe revision and response fields.';process.exitCode=1;}
report.checkedAt=new Date().toISOString();fs.writeFileSync('docs/image-republish-check-2026-11-30.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,imageId:id,before:report.before?.source,after:report.after?.source,job:report.job,error:report.error}));
