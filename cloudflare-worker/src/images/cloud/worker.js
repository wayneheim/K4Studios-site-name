import {read,update,verifiedPolicy,reserveWake,lockPublisher,assertPublisher,unlockPublisher,budgetStatus,nextDay,nextMonth,cycleOf} from './ledger.js';
import {prepareCloudImage} from './generation.js';import {isNamedGallery,currentImageReady} from '../acquisition.js';import {pendingImageJobKey,imageJobKey} from '../job-store.js';
import {createOwnerApi} from './smugmug.js';
import {refreshStorage} from './storage.js';
import {publishNativeImage} from '../native-publisher.js';
import {purgeReleaseData} from '../release-purge.js';
const POLICY='manager/cloud/policy.json',STATE='manager/cloud/state.json';
const CATALOG_LOADER_REVISION='live-leaf-v2';
const response=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
const safeError=error=>/^(Source derivative is watermarked|Watermark status unavailable|Source changed during preparation|Source JPEG validation failed|Output validation failed|R2 verification failed|Free storage guard reached|Account storage verification unavailable|Owner connection unavailable|Registry changed during preparation|SmugMug HTTP \d+|Display JPEG HTTP \d+|Provider transformation allowance reached|WebP conversion unavailable)$/.test(error.message)?error.message:'Cloud preparation failed; retry available';
async function catalogFor(env){
 const bucket=env.IMAGE_REGISTRY,{value:cached}=await read(bucket,'manager/cloud/catalog.json');
 if(cached?.loaderRevision===CATALOG_LOADER_REVISION&&Date.now()-Date.parse(cached.fetchedAt)<300000)return cached;
 try{
  const url=new URL(env.CATALOG_URL);if(url.protocol!=='https:'||!['image-r2-test-20261130--k4studios.netlify.app','www.k4studios.com'].includes(url.hostname)||url.pathname!=='/image-delivery-catalog.json')throw Error('Invalid catalog origin');
  url.searchParams.set('catalog',CATALOG_LOADER_REVISION);
  // Workers without fetch_redirect_error reject redirect:'error' before making
  // a request. Manual mode also forbids following redirects to other origins.
  const fetched=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:'manual'});if(!fetched.ok){await fetched.body?.cancel();throw Error('Catalog HTTP '+fetched.status);}const data=await fetched.json();
  if(data.version!==1||!Array.isArray(data.galleries)||!data.images||!data.sizes||data.galleries.some(gallery=>!isNamedGallery(gallery)))throw Error('Invalid named catalog');
  const entries=Object.entries(data.images);if(entries.length>20000||entries.some(([id,members])=>!/^i-[A-Za-z0-9]+$/.test(id)||!Array.isArray(members)||!members.length||members.some(index=>!Number.isInteger(index)||!data.galleries[index])||!data.sizes[id]))throw Error('Invalid named catalog');
  const value={...data,loaderRevision:CATALOG_LOADER_REVISION,fetchedAt:new Date().toISOString()};await bucket.put('manager/cloud/catalog.json',JSON.stringify(value));
  await bucket.put('manager/eligible.json',JSON.stringify({version:1,galleries:data.galleries,images:data.images}),{httpMetadata:{contentType:'application/json'}});
  return value;
 }catch(error){if(cached){await bucket.put('manager/cloud/catalog.json',JSON.stringify({...cached,lastRefreshAttempt:new Date().toISOString(),lastRefreshError:String(error.name+': '+error.message).slice(0,180)}));return cached;}throw Error('Named gallery catalog unavailable');}
}
async function saveState(env,id,result){
 await update(env.IMAGE_REGISTRY,STATE,old=>{
  if(!old?.readyIds)throw Error('Cloud inventory not initialized');const ready=new Set(old.readyIds),failed={...old.failed};
  if(result.state==='ready'){ready.add(id);delete failed[id];}
  else if(result.state==='failed'){ready.delete(id);failed[id]=result.reason;}
  else if(result.state==='pending'){ready.delete(id);delete failed[id];}
  return {...old,readyIds:[...ready],failed,updatedAt:new Date().toISOString()};
 });
}
async function publishStatus(env,policy){
 const bucket=env.IMAGE_REGISTRY,[state,catalog,budget]=await Promise.all([read(bucket,STATE),read(bucket,'manager/cloud/catalog.json'),budgetStatus(bucket,policy)]);
 if(!state.value||!catalog.value)return;
 const ready=new Set(state.value.readyIds),failed=state.value.failed||{},data=catalog.value;
 const ids=Object.keys(data.images),galleries=data.galleries.map((id,index)=>{
  const members=ids.filter(imageId=>data.images[imageId].includes(index));
  return {id,label:id.replace(/^Galleries\//,'').replaceAll('/',' / '),images:members.length,ready:members.filter(imageId=>ready.has(imageId)).length,requiredConversions:members.filter(imageId=>!ready.has(imageId)).length*3,lastScanAt:state.value.scanDates?.[id]||null};
 });
 const failedCount=ids.filter(id=>failed[id]&&!ready.has(id)).length,readyCount=ids.filter(id=>ready.has(id)).length;
 await bucket.put('manager/catalog.json',JSON.stringify({galleries}),{httpMetadata:{contentType:'application/json'}});
 await bucket.put('manager/status.json',JSON.stringify({galleries,progress:{total:ids.length,ready:readyCount,failed:failedCount,queued:Math.max(0,ids.length-readyCount-failedCount),running:0,largeWebpReady:readyCount,largeWebpRemaining:0,profile:'webp-s60-m50-l75-v2',encoder:'cloudflare-images',cloudflareTransformsUsed:budget.cloudflareTransformsUsed},budget,runnerMode:'cloud',runnerLastSeenAt:new Date().toISOString()}),{httpMetadata:{contentType:'application/json'}});
}
async function wake(env,id,now=Date.now()){
 const bucket=env.IMAGE_REGISTRY,key=pendingImageJobKey(id),{object,value:job}=await read(bucket,key);
 if(!job||!['queued','running'].includes(job.state)||(job.state==='running'&&Date.parse(job.leaseUntil||'')>now)||Date.parse(job.notBefore||'')>now||Date.parse(job.wakeAfter||'')>now)return false;
 if(!await reserveWake(bucket,now))return false;
 const saved=await bucket.put(key,JSON.stringify({...job,wakeAfter:new Date(now+2*60000).toISOString()}),{onlyIf:{etagMatches:object.etag},httpMetadata:{contentType:'application/json'}});if(!saved)return false;
 try{await env.IMAGE_WORK.send({id});return true;}
 catch{
  await update(bucket,key,old=>old?{...old,state:'queued',notBefore:nextDay(now),wakeAfter:null,error:'Cloud queue unavailable; retained for retry'}:null);return false;
 }
}
export async function pump(env){
 const {value:policy}=await read(env.IMAGE_REGISTRY,POLICY);if(!verifiedPolicy(policy))return {enabled:false,reason:'Cloud usage verification required'};
 const lease=(await read(env.IMAGE_REGISTRY,'manager/cloud/publisher.json')).value;
 if(lease?.owner?.startsWith('local:')&&Date.parse(lease.expiresAt)>Date.now()){await publishStatus(env,policy);return {enabled:true,sent:0,localPublisher:true};}
 await catalogFor(env);let cursor,sent=0;
 do{const page=await env.IMAGE_REGISTRY.list({prefix:'manager/pending/',limit:100,...(cursor?{cursor}:{})});for(const item of page.objects){const id=item.key.match(/\/([a-f0-9-]{36})\.json$/i)?.[1];if(id&&await wake(env,id))sent++;}cursor=page.truncated?page.cursor:null;}while(cursor&&sent<1000);
 await publishStatus(env,policy);return {enabled:true,sent};
}
export async function consume(env,id){
 if(!/^[a-f0-9-]{36}$/i.test(id||''))return;
 const bucket=env.IMAGE_REGISTRY,{value:policy}=await read(bucket,POLICY);if(!verifiedPolicy(policy))return;
 const owner=crypto.randomUUID();if(!await lockPublisher(bucket,owner)){await update(bucket,pendingImageJobKey(id),old=>old?.state==='queued'?{...old,wakeAfter:null,notBefore:new Date(Date.now()+60000).toISOString()}:null);return;}
 const key=pendingImageJobKey(id);let job;
 try{
  const {object,value}=await read(bucket,key),now=Date.now();job=value;
  if(!job||!['queued','running'].includes(job.state)||(job.state==='running'&&Date.parse(job.leaseUntil||'')>now)||Date.parse(job.notBefore||'')>now)return;
  if(!['acquire','scan','batch'].includes(job.kind)||job.freeOnly!==true)throw Error('Unsupported cloud job');
  const catalog=await catalogFor(env),galleryIndex=catalog.galleries.indexOf(job.gallery);if(galleryIndex<0)throw Error('Gallery outside named scope');
  const members=Object.keys(catalog.images).filter(imageId=>catalog.images[imageId].includes(galleryIndex)&&(job.kind!=='acquire'||imageId===job.imageId));
  if(!members.length)throw Error('Image outside named scope');
  const cursor=Number.isInteger(job.cursor)?job.cursor:0;if(cursor>=members.length)return;
  job={...job,state:'running',claimId:owner,leaseUntil:new Date(now+20*60000).toISOString(),wakeAfter:null,updatedAt:new Date(now).toISOString()};
  const claimed=await bucket.put(key,JSON.stringify(job),{onlyIf:{etagMatches:object.etag},httpMetadata:{contentType:'application/json'}});if(!claimed)return;
  const imageId=members[cursor],item={id:imageId,sizes:catalog.sizes[imageId],galleries:catalog.images[imageId].map(index=>catalog.galleries[index])};
  let result;
  try{result=await prepareCloudImage(env,item,job.kind,policy,{assertLease:()=>assertPublisher(bucket,owner)});}
  catch(error){
   const nativeRetry=/^Native (?:targeted purge failed; repair remains pending|cache purge is not configured)$/.test(error.message);
   const reason=nativeRetry?'Native delivery promotion is awaiting a verified cache purge':safeError(error);
   if(error.providerLimit){await update(bucket,'manager/cloud/budget/'+cycleOf(Date.now())+'.json',old=>({...old,providerExhausted:true}));result={state:'deferred',reason,retryAt:nextMonth(Date.now())};}
   else if(nativeRetry)result={state:'deferred',reason,retryAt:new Date(Date.now()+300000).toISOString()};
   else if(reason==='Free storage guard reached'||reason==='Account storage verification unavailable'||reason==='Owner connection unavailable')result={state:'deferred',reason,retryAt:new Date(Date.now()+3600000).toISOString()};
   else if(/HTTP (429|5\d\d)$/.test(reason)||reason==='Source changed during preparation'||reason==='WebP conversion unavailable')result={state:'deferred',reason,retryAt:new Date(Date.now()+Math.max(60,error.retrySeconds||300)*1000).toISOString()};
   else result={state:'failed',reason};
  }
  if(result.state==='deferred'){
   const pointer=(await read(bucket,'registry/'+imageId+'.json')).value;if(!currentImageReady(pointer))await saveState(env,imageId,{state:'pending'});
   await update(bucket,key,old=>old?.claimId===owner?{...old,state:'queued',leaseUntil:null,wakeAfter:null,notBefore:result.retryAt||new Date(Date.now()+3600000).toISOString(),error:result.reason,updatedAt:new Date().toISOString()}:null);return;
  }
  if(result.state!=='skipped')await saveState(env,imageId,result);
  const totals={checked:(job.checked||0)+1,changed:(job.changed||0)+(result.changed?1:0),failed:(job.failed||0)+(result.state==='failed'?1:0)};
  const finished=cursor+1>=members.length;
  const updated={...job,...totals,cursor:cursor+1,state:finished?(totals.failed?'failed':'completed'):'queued',leaseUntil:null,wakeAfter:null,notBefore:null,updatedAt:new Date().toISOString(),result:`${totals.checked} checked, ${totals.changed} updated, ${totals.failed} failed`,error:result.reason?imageId+': '+result.reason:null};
  await assertPublisher(bucket,owner);const saved=await update(bucket,key,old=>old?.claimId===owner?updated:null);if(!saved)throw Error('Job ownership changed');
  if(finished){
   if(job.kind==='scan'&&!totals.failed){const completedAt=new Date().toISOString();await bucket.put('manager/scans/'+encodeURIComponent(job.gallery)+'.json',JSON.stringify({completedAt}));await update(bucket,STATE,old=>({...old,scanDates:{...old.scanDates,[job.gallery]:completedAt}}));}
   // Write history before deleting authoritative pending, just like the local bridge.
   await bucket.put(imageJobKey(id),JSON.stringify(updated),{httpMetadata:{contentType:'application/json'}});await bucket.delete(key);
  }else await wake(env,id);
 }finally{await unlockPublisher(bucket,owner);await publishStatus(env,policy);}
}
export default {
 async scheduled(controller,env,ctx){ctx.waitUntil(pump(env));},
 async queue(batch,env){
  for(const message of batch.messages){
   try{await consume(env,message.body?.id);}
   catch(error){
    console.warn('Image queue delivery interrupted:',safeError(error));
    const id=message.body?.id;
    if(/^[a-f0-9-]{36}$/i.test(id||'')){
     try{await update(env.IMAGE_REGISTRY,pendingImageJobKey(id),old=>old?.state==='queued'
      ?{...old,wakeAfter:null,notBefore:old.notBefore&&Date.parse(old.notBefore)>Date.now()?old.notBefore:new Date(Date.now()+60000).toISOString(),error:'Cloud queue interrupted; retained for automatic retry'}:null);}catch{/* Durable pending and wake expiry still provide recovery. */}
    }
   }
   message.ack();
  }
 },
 async fetch(request,env){
  if(!env.IMAGE_CLOUD_TOKEN||request.headers.get('Authorization')!=='Bearer '+env.IMAGE_CLOUD_TOKEN)return response({error:'Unauthorized'},401);
  const path=new URL(request.url).pathname;
  if(path.startsWith('/jobs/')&&request.method==='GET'){
   const id=path.slice('/jobs/'.length);if(!/^[a-f0-9-]{36}$/i.test(id))return response({error:'Invalid queued job'},400);
   const [pending,history]=await Promise.all([read(env.IMAGE_REGISTRY,pendingImageJobKey(id)),read(env.IMAGE_REGISTRY,imageJobKey(id))]);
   return response({checkedAt:new Date().toISOString(),pending:pending.value,history:history.value});
  }
  if(path==='/status'&&request.method==='GET'){const {value:policy}=await read(env.IMAGE_REGISTRY,POLICY);const state=(await read(env.IMAGE_REGISTRY,STATE)).value;return response({enabled:verifiedPolicy(policy),initialized:!!state,budget:await budgetStatus(env.IMAGE_REGISTRY,policy),nativeDeliveryConnected:!!env.IMAGE_PUBLIC_DISPLAY,nativePurgeConfigured:!!env.IMAGE_PUBLIC_PURGE_TOKEN,ownerConnected:['SMUGMUG_API_KEY','SMUGMUG_API_SECRET','SMUGMUG_ACCESS_TOKEN','SMUGMUG_ACCESS_TOKEN_SECRET'].every(name=>!!env[name])});}
  if(path==='/initialize'&&request.method==='POST'){
   const raw=await request.text();if(raw.length>1000000)return response({error:'Too large'},413);let body;try{body=JSON.parse(raw);}catch{return response({error:'Invalid metadata'},400);}
   const catalog=body.catalog,state=body.state;
   if(catalog?.version!==1||!Array.isArray(catalog.galleries)||catalog.galleries.some(g=>!isNamedGallery(g))||!catalog.images||!catalog.sizes||!Array.isArray(state?.readyIds)||state.readyIds.length>20000||state.readyIds.some(id=>!/^i-[A-Za-z0-9]+$/.test(id)||!catalog.images[id]))return response({error:'Invalid named inventory'},400);
   if((await read(env.IMAGE_REGISTRY,STATE)).value)return response({error:'Already initialized'},409);
   await env.IMAGE_REGISTRY.put(POLICY,JSON.stringify({enabled:false,imagesPlan:null,monthlyLimit:4500,verifiedBy:null,baselineUsed:0}));
   await env.IMAGE_REGISTRY.put('manager/cloud/catalog.json',JSON.stringify({...catalog,fetchedAt:new Date().toISOString()}));
   await env.IMAGE_REGISTRY.put(STATE,JSON.stringify(state),{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
   return response({initialized:true,enabled:false});
  }
  if(path==='/configure'&&request.method==='POST'){
   let policy;try{policy=await request.json();}catch{return response({error:'Invalid policy'},400);}
   if(policy.enabled===true&&(!verifiedPolicy(policy)||!['SMUGMUG_API_KEY','SMUGMUG_API_SECRET','SMUGMUG_ACCESS_TOKEN','SMUGMUG_ACCESS_TOKEN_SECRET'].every(name=>!!env[name])))return response({error:'Verified free allowance and owner connection required'},409);
   if(policy.enabled===true&&!(await read(env.IMAGE_REGISTRY,STATE)).value)return response({error:'Initialize inventory first'},409);
   await env.IMAGE_REGISTRY.put(POLICY,JSON.stringify(policy),{httpMetadata:{contentType:'application/json'}});
   if(policy.enabled===true){await env.IMAGE_REGISTRY.put('manager/executor.json',JSON.stringify({mode:'cloud',updatedAt:new Date().toISOString()}),{httpMetadata:{contentType:'application/json'}});await publishStatus(env,policy);}
   return response({enabled:verifiedPolicy(policy)});
  }
  if(path==='/pump'&&request.method==='POST'){
   if(request.headers.get('Content-Type')?.startsWith('application/json')){
    let body;try{body=await request.json();}catch{return response({error:'Invalid dispatch request'},400);}
    if(!/^[a-f0-9-]{36}$/i.test(body.retryJob||''))return response({error:'Invalid queued job'},400);
    // A private recovery action may clear a lost wakeup, never a quota or
    // provider backoff, active lease, completed record, or conversion budget.
    await update(env.IMAGE_REGISTRY,pendingImageJobKey(body.retryJob),old=>old?.state==='queued'&&!(Date.parse(old.notBefore||'')>Date.now())?{...old,wakeAfter:null}:null);
   }
   return response(await pump(env));
  }
  if(path.startsWith('/publisher/')&&request.method==='POST'){
   let body;try{body=await request.json();}catch{return response({error:'Invalid publisher'},400);}
   if(!/^local:[a-f0-9-]{36}$/i.test(body.owner||''))return response({error:'Invalid local publisher'},400);
   if(path==='/publisher/acquire')return await lockPublisher(env.IMAGE_REGISTRY,body.owner)?response({claimed:true}):response({claimed:false},409);
   if(path==='/publisher/renew'){
    try{await assertPublisher(env.IMAGE_REGISTRY,body.owner);const renewed=await update(env.IMAGE_REGISTRY,'manager/cloud/publisher.json',old=>old?.owner===body.owner?{...old,expiresAt:new Date(Date.now()+20*60000).toISOString()}:null);return response({renewed:!!renewed},renewed?200:409);}catch{return response({renewed:false},409);}
   }
   if(path==='/publisher/release'){await unlockPublisher(env.IMAGE_REGISTRY,body.owner);return response({released:true});}
   if(path==='/publisher/purge-files'){
    try{await assertPublisher(env.IMAGE_REGISTRY,body.owner);}catch{return response({error:'Publisher lease expired'},409);}
    return response(await purgeReleaseData(env,body.files));
   }
   if(path==='/publisher/project'){
    try{await assertPublisher(env.IMAGE_REGISTRY,body.owner);}catch{return response({error:'Publisher lease expired'},409);}
    const pointer=body.pointer;
    if(!currentImageReady(pointer)||!pointer.galleries?.length||pointer.galleries.some(g=>!isNamedGallery(g)||/^\/?Other\/Expeditions(?:\/|$)/i.test(g)))return response({error:'Invalid permanent prepared generation'},400);
    return response(await publishNativeImage(env,pointer,{assertLease:()=>assertPublisher(env.IMAGE_REGISTRY,body.owner)}));
   }
   if(path==='/publisher/sync'){
    try{await assertPublisher(env.IMAGE_REGISTRY,body.owner);}catch{return response({error:'Publisher lease expired'},409);}
    if(!Array.isArray(body.ids)||body.ids.length>20||body.ids.some(id=>!/^i-[A-Za-z0-9]+$/.test(id)))return response({error:'Invalid image list'},400);
    const catalog=await catalogFor(env),states=[];
    for(const id of body.ids){
     const pointer=(await read(env.IMAGE_REGISTRY,'registry/'+id+'.json')).value,ready=currentImageReady(pointer);
     // A graduation can be physically prepared before the next public catalog
     // is deployed. The authenticated publisher may synchronize that verified
     // named generation now, so it is already ready when the catalog refreshes.
     if(!catalog.images[id]&&(!ready||!pointer.galleries?.length||pointer.galleries.some(g=>!isNamedGallery(g)||/^\/?Other\/Expeditions(?:\/|$)/i.test(g))))continue;
     if(ready)await publishNativeImage(env,pointer,{assertLease:()=>assertPublisher(env.IMAGE_REGISTRY,body.owner)});
     states.push({id,ready});
    }
    await update(env.IMAGE_REGISTRY,STATE,old=>{const ready=new Set(old.readyIds),failed={...old.failed};for(const state of states){if(state.ready){ready.add(state.id);delete failed[state.id];}else{ready.delete(state.id);if(body.failures?.[state.id])failed[state.id]=safeError(Error(String(body.failures[state.id]).slice(0,200)));}}return {...old,readyIds:[...ready],failed,updatedAt:new Date().toISOString()};});
    const policy=(await read(env.IMAGE_REGISTRY,POLICY)).value;await publishStatus(env,policy);return response({synced:body.ids.length});
   }
  }
  if(path==='/storage-refresh'&&request.method==='POST'){
   const owner=crypto.randomUUID();if(!await lockPublisher(env.IMAGE_REGISTRY,owner))return response({error:'Publisher busy'},409);
   try{return response(await refreshStorage(env));}finally{await unlockPublisher(env.IMAGE_REGISTRY,owner);}
  }
  if(path==='/rehearse'&&request.method==='POST'){
   const body=await request.json();if(!verifiedPolicy(body.policy)||!/^i-[A-Za-z0-9]+$/.test(body.id||''))return response({error:'Verified Free policy required'},409);
   const catalog=await catalogFor(env);if(!catalog.images[body.id])return response({error:'Outside named scope'},403);
   const owner=crypto.randomUUID();if(!await lockPublisher(env.IMAGE_REGISTRY,owner))return response({error:'Publisher busy'},409);
   const run=crypto.randomUUID(),prefix='manager/cloud/rehearsal/'+run+'/',actual=env.IMAGE_REGISTRY;
   const scoped=key=>/^(?:(registry|webp|display)\/|manager\/native\/prepared\/)/.test(key)?prefix+key:key;
   const isolated={get:(key,...args)=>actual.get(scoped(key),...args),put:(key,...args)=>actual.put(scoped(key),...args),list:(...args)=>actual.list(...args)};
   try{
    const item={id:body.id,sizes:catalog.sizes[body.id],galleries:catalog.images[body.id].map(index=>catalog.galleries[index])};
    const result=await prepareCloudImage({...env,IMAGE_REGISTRY:isolated,IMAGE_PUBLIC_DISPLAY:undefined},item,'acquire',body.policy,{assertLease:()=>assertPublisher(actual,owner)});
    const pointer=(await read(isolated,'registry/'+body.id+'.json')).value;
    return response({result,run,prefix,assets:pointer?.active?.assets,budget:await budgetStatus(actual,body.policy),publicRegistryChanged:false});
   }catch(error){return response({error:safeError(error),publicRegistryChanged:false},503);}finally{await unlockPublisher(actual,owner);}
  }
  if(path==='/owner-status'&&request.method==='GET'){
   try{const body=await createOwnerApi(env)('/api/v2!authuser');const verified=!!env.SMUGMUG_OWNER_URI&&body.Response?.User?.Uri===env.SMUGMUG_OWNER_URI;return response({ownerVerified:verified,transforms:0},verified?200:409);}
   catch{return response({ownerVerified:false,error:'Owner connection unavailable'},503);}
  }
  if(path==='/probe'&&request.method==='POST'){
   const body=await request.json();if(!/^display\/i-[A-Za-z0-9]+\/[a-f0-9]{32}\/webp-s60-m50(?:-v1|-l75-v2)\/(?:xl|x2)\.jpg$/.test(body.key||''))return response({error:'Probe outside display scope'},403);
   const object=await env.IMAGE_REGISTRY.get(body.key);if(!object)return response({error:'Not found'},404);const info=await env.IMAGES.info(object.body);return response({info,transforms:0});
  }
  return response({error:'Not found'},404);
 }
};
