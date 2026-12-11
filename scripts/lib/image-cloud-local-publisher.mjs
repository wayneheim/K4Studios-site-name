import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
export async function acquireCloudLocalPublisher(root){
 const supplied=process.env.K4_IMAGE_PUBLISHER_TOKEN;
 const info=supplied?{worker:'k4-image-cloud-test',origin:'https://k4-image-cloud-test.wayneheim.workers.dev'}:JSON.parse(fs.readFileSync(path.join(root,'tmp/image-migration/cloud/deployment.json'))),auth=supplied?{token:supplied}:JSON.parse(fs.readFileSync(path.join(root,'tmp/image-migration/cloud/auth.json')));
 if(info.worker!=='k4-image-cloud-test'||info.origin!=='https://k4-image-cloud-test.wayneheim.workers.dev')throw Error('Unexpected cloud publisher target');
 const owner='local:'+crypto.randomUUID();let lost=false;
 const request=async(action,extra={})=>{
  const response=await fetch(info.origin+'/publisher/'+action,{method:'POST',headers:{Authorization:'Bearer '+auth.token,'Content-Type':'application/json'},body:JSON.stringify({owner,...extra}),signal:AbortSignal.timeout(30000)});
  if(!response.ok){await response.body?.cancel();throw Error(response.status===409?'Cloud publisher busy or lease expired':'Cloud publisher unavailable');}
  return response.json();
 };
 for(let attempt=0;;attempt++){
  try{await request('acquire');break;}catch(error){if(attempt>=11||!/Cloud publisher busy/.test(error.message))throw error;await new Promise(resolve=>setTimeout(resolve,500));}
 }
 const heartbeat=setInterval(()=>request('renew').catch(()=>{lost=true;}),60000);heartbeat.unref();
 return {
  async assert(){if(lost)throw Error('Cloud publisher lease expired');await request('renew');},
  async project(pointer){if(lost)throw Error('Cloud publisher lease expired');return request('project',{pointer});},
  async purgeFiles(files){if(lost)throw Error('Cloud publisher lease expired');return request('purge-files',{files});},
  async sync(ids,failures={}){for(let offset=0;offset<ids.length;offset+=20){if(lost)throw Error('Cloud publisher lease expired');const chunk=ids.slice(offset,offset+20);await request('sync',{ids:chunk,failures:Object.fromEntries(chunk.filter(id=>failures[id]).map(id=>[id,failures[id]]))});}},
  async release(){clearInterval(heartbeat);await request('release');},
 };
}
