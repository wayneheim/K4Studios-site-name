import {renderGallery,renderIndex} from './render.js';
import defaultSources from './sources.generated.js';
import {galleryState} from './policy.js';
const POLICY='public, max-age=0, s-maxage=60, must-revalidate';
const ref=value=>typeof value==='string'?value:value?.Uri;
const digest=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const read=async(bucket,key)=>{const object=await bucket.get(key);return object?object.json():null;};
function mark(a){return {ImageCount:a.ImageCount,LastUpdated:a.LastUpdated,ImagesLastUpdated:a.ImagesLastUpdated,SortMethod:a.SortMethod,SortDirection:a.SortDirection,Title:a.Title||''};}
function imageURL(value){const u=new URL(value);if(u.protocol!=='https:'||!u.hostname.endsWith('.smugmug.com'))throw Error('Invalid public photo URL');return value;}
export async function refreshExpeditions(env,{trigger='scheduled',fetcher=fetch,forceSlug=null,now=Date.now(),sources=defaultSources}={}){
 const started=Date.now(),checkedAt=new Date(now).toISOString(),controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
 const stats={trigger,apiRequests:0,htmlWrites:0,dataWrites:0,metadataWrites:0,r2Reads:0,published:false,noChange:false,checkedGalleries:0,pendingGalleries:0};
 let previousStatus,previous,states={};
 async function get(key){stats.r2Reads++;return read(env.EXPEDITIONS,key);}
 async function api(uri,query={}){
  if(stats.apiRequests>=40)throw Error('SmugMug request ceiling reached');stats.apiRequests++;
  if(controller.signal.aborted)throw Error('Refresh deadline reached');
  const url=new URL(uri,'https://api.smugmug.com');if(url.origin!=='https://api.smugmug.com')throw Error('Invalid API origin');
  url.searchParams.set('APIKey',env.SMUGMUG_API_KEY);for(const [k,v]of Object.entries(query))url.searchParams.set(k,String(v));
  let response;try{response=await fetcher(url,{headers:{Accept:'application/json'},signal:controller.signal});}catch{throw Error('SmugMug request failed');}
  if(!response.ok)throw Error('SmugMug HTTP '+response.status);const data=await response.json();if(data.Code&&data.Code!==200)throw Error('SmugMug response failed');return data;
 }
 async function albums(list){const map=new Map();for(let i=0;i<list.length;i+=25){const batch=list.slice(i,i+25),keys=batch.map(s=>s.albumUri.split('/').at(-1)).join(',');const body=await api('/api/v2/album/'+keys,{_filter:'AlbumKey,ImageCount,LastUpdated,ImagesLastUpdated,SortMethod,SortDirection,Title',_filteruri:'AlbumImages'});let rows=body.Response?.Album;rows=Array.isArray(rows)?rows:[rows];
  for(const a of rows){if(!a||!Number.isInteger(a.ImageCount)||!a.ImagesLastUpdated)throw Error('Album change markers unavailable');map.set(a.AlbumKey||batch[0].albumUri.split('/').at(-1),a);}
  for(const s of batch)if(!map.has(s.albumUri.split('/').at(-1)))throw Error('Incomplete metadata batch');
 }return map;}
 async function put(key,body,type){if(controller.signal.aborted)throw Error('Refresh deadline reached');await env.EXPEDITIONS.put(key,body,{httpMetadata:{contentType:type,cacheControl:POLICY}});}
 async function status(error){
  stats.metadataWrites++;const day=checkedAt.slice(0,10),daily={...(previousStatus?.daily||{})};
  const row={scheduledExecutions:0,manualExecutions:0,apiRequests:0,htmlWrites:0,dataWrites:0,metadataWrites:0,r2Reads:0,noChangeRuns:0,failedRuns:0,...daily[day]};
  row[trigger==='scheduled'?'scheduledExecutions':'manualExecutions']++;for(const k of ['apiRequests','htmlWrites','dataWrites','metadataWrites','r2Reads'])row[k]+=stats[k];if(stats.noChange)row.noChangeRuns++;if(error)row.failedRuns++;daily[day]=row;for(const k of Object.keys(daily).sort().slice(0,-10))delete daily[k];
  const result={lastCheck:checkedAt,lastSuccess:error?previousStatus?.lastSuccess||null:checkedAt,lastChange:stats.published?checkedAt:previousStatus?.lastChange||null,revision:previous?.revision||null,galleries:Object.fromEntries(sources.map(s=>[s.slug,galleryState(s,states[s.slug],now)])),lastRun:{...stats,elapsedMs:Date.now()-started,error:error||null},daily};
  await put('status.json',JSON.stringify(result),'application/json; charset=utf-8');return result;
 }
 try{
  [previousStatus,previous]=await Promise.all([get('status.json'),get('revision.json')]);
  states=structuredClone(previousStatus?.galleries||{});
  const due=sources.filter(s=>forceSlug?forceSlug===s.slug:trigger==='manual'||galleryState(s,states[s.slug],now).due);
  if(!due.length){stats.noChange=true;return await status();}
  if(!env.SMUGMUG_API_KEY)throw Error('Encrypted read key unavailable');
  const metadata=await albums(due);stats.checkedGalleries=due.length;
  const galleries=new Map(),changed=[];
  for(const s of due){const a=metadata.get(s.albumUri.split('/').at(-1)),old=states[s.slug],marker=mark(a),state={...galleryState(s,old,now),lastCheck:checkedAt,marker};states[s.slug]=state;
   if(old?.marker&&JSON.stringify(old.marker)===JSON.stringify(marker)&&!old.pending)continue;
   const oldRevision=previous?.galleries?.[s.slug]||previous?.revision;
   const cached=oldRevision?await get('revisions/'+oldRevision+'/data/'+s.slug+'.json'):null;
   // Reserve a validation read. Oversized simultaneous changes are queued,
   // never paid for by extra executions or exposed as a partial revision.
   if(stats.apiRequests+Math.ceil(a.ImageCount/100)+1>40){state.pending=true;stats.pendingGalleries++;continue;}
   const images=[],endpoint=ref(a.Uris?.AlbumImages);if(!endpoint)throw Error('Album image endpoint unavailable');
   for(let offset=1;offset<=a.ImageCount;offset+=100){const body=await api(endpoint,{start:offset,count:100,_expand:'ImageSizeDetails',_verbosity:1});
    for(const image of body.Response?.AlbumImage||[]){const details=body.Expansions?.[ref(image.Uris?.ImageSizeDetails)]?.ImageSizeDetails,thumb=details?.ImageSizeMedium||details?.ImageSizeSmall||details?.ImageSizeLarge,large=details?.ImageSizeLarge||thumb;
     if(!/^[A-Za-z0-9]+$/.test(image.ImageKey||'')||!thumb?.Url||!large?.Url)throw Error('Incomplete photo metadata');images.push({key:image.ImageKey,title:image.Title||'',thumbnailUrl:imageURL(thumb.Url),srcL:imageURL(large.Url),width:Number(large.Width||thumb.Width||1),height:Number(large.Height||thumb.Height||1)});
    }
   }
   if(images.length!==a.ImageCount||new Set(images.map(i=>i.key)).size!==images.length)throw Error('Incomplete gallery snapshot');
   const validated=(await albums([s])).get(s.albumUri.split('/').at(-1));if(JSON.stringify(mark(validated))!==JSON.stringify(marker))throw Error('Gallery changed during refresh');
   const gallery={...s,images,total:images.length},contentHash=await digest(JSON.stringify(gallery));state.contentHash=contentHash;state.pending=false;
   const different=!cached||JSON.stringify(cached)!==JSON.stringify(gallery);
   if(different){state.lastChange=checkedAt;if(state.mode==='closed')state.mode='auto';galleries.set(s.slug,gallery);changed.push(s);}
   else if(!old?.lastChange)state.lastChange=new Date(Math.max(Date.parse(a.LastUpdated)||0,Date.parse(a.ImagesLastUpdated)||0)||now).toISOString();
   // First migration retains the real upstream modification date.
   if(!old?.marker&&!different)state.lastChange=new Date(Math.max(Date.parse(a.LastUpdated)||0,Date.parse(a.ImagesLastUpdated)||0)||now).toISOString();
  }
  if(!changed.length){stats.noChange=stats.pendingGalleries===0;return await status();}
  const templates=await get('refresh/templates.json');if(!templates)throw Error('Approved page templates unavailable');
  for(const s of sources)if(!galleries.has(s.slug)){const rev=previous?.galleries?.[s.slug]||previous?.revision,old=rev?await get('revisions/'+rev+'/data/'+s.slug+'.json'):null;if(!old)throw Error('Previous complete gallery unavailable');galleries.set(s.slug,old);}
  const all=sources.map(s=>galleries.get(s.slug)),contentHash=await digest(JSON.stringify(all)),revision=contentHash.slice(0,20),pages=Object.fromEntries(all.map(g=>[g.slug,Math.max(1,Math.ceil(g.total/24))])),galleryRevisions={...(previous?.galleries||Object.fromEntries(sources.map(s=>[s.slug,previous?.revision])))};
  const objects=[{key:'Other/Expeditions/index.html',body:renderIndex(templates.index,all,revision),type:'text/html; charset=utf-8',kind:'htmlWrites'}];
  for(const s of changed){const g=galleries.get(s.slug);if(!templates.galleries[s.slug])throw Error('Gallery template unavailable');galleryRevisions[s.slug]=revision;
   for(let p=1;p<=pages[s.slug];p++)objects.push({key:'Other/Expeditions/'+s.slug+(p>1?'/pages/'+p:'')+'/index.html',body:renderGallery(templates.galleries[s.slug],g,p,revision),type:'text/html; charset=utf-8',kind:'htmlWrites'});
   objects.push({key:'data/'+s.slug+'.json',body:JSON.stringify(g),type:'application/json; charset=utf-8',kind:'dataWrites'});
  }
  for(let i=0;i<objects.length;i+=5)await Promise.all(objects.slice(i,i+5).map(async o=>{await put('revisions/'+revision+'/'+o.key,o.body,o.type);stats[o.kind]++;}));
  const next={revision,contentHash,pages,galleries:galleryRevisions,publishedAt:checkedAt};await put('revision.json',JSON.stringify(next),'application/json; charset=utf-8');stats.metadataWrites++;previous=next;stats.published=true;
  return await status();
 }catch(error){const message=error?.message||'Refresh failed';// Uncommitted changes remain pending so the next wake retries them.
  for(const state of Object.values(states))if(state.lastCheck===checkedAt)state.pending=true;
  if(previousStatus!==undefined)try{return await status(message);}catch{}throw Error(message);
 }finally{clearTimeout(timeout);console.log(JSON.stringify({event:'expedition_refresh',...stats}));}
}
export default {
 async scheduled(event,env,ctx){ctx.waitUntil(refreshExpeditions(env));},
 async fetch(request,env){
  if(!env.REFRESH_ADMIN_TOKEN||request.headers.get('Authorization')!=='Bearer '+env.REFRESH_ADMIN_TOKEN)return new Response('Not Found',{status:404});
  const url=new URL(request.url),json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  if(request.method==='GET'&&url.pathname==='/admin/status'){const data=await read(env.EXPEDITIONS,'status.json');return json({...data,galleries:Object.fromEntries(defaultSources.map(s=>[s.slug,galleryState(s,data?.galleries?.[s.slug])]))});}
  if(request.method==='POST'&&url.pathname==='/admin/refresh'){
   let input={};try{if(request.headers.get('content-type')?.includes('application/json'))input=await request.json();}catch{return json({error:'Invalid request'},400);}
   if(input.slug&&!defaultSources.some(s=>s.slug===input.slug))return json({error:'Unknown gallery'},400);
   try{const result=await refreshExpeditions(env,{trigger:'manual',forceSlug:input.slug||null});return json(result,result.lastRun.error?503:200);}catch{return json({error:'Refresh failed; previous revision retained'},503);}
  }
  if(request.method==='POST'&&url.pathname==='/admin/policy'){
   let input;try{input=await request.json();}catch{return json({error:'Invalid request'},400);}
   const source=defaultSources.find(s=>s.slug===input.slug);if(!source||!['auto','pinned','closed'].includes(input.mode))return json({error:'Invalid gallery policy'},400);
   const state=await read(env.EXPEDITIONS,'status.json')||{};state.galleries||={};state.galleries[source.slug]={...galleryState(source,state.galleries[source.slug]),mode:input.mode};
   if(input.mode==='pinned')state.galleries[source.slug].pending=true;
   await env.EXPEDITIONS.put('status.json',JSON.stringify(state),{httpMetadata:{contentType:'application/json',cacheControl:POLICY}});return json({saved:true,gallery:galleryState(source,state.galleries[source.slug])});
  }
  if(request.method==='PUT'&&url.pathname==='/admin/templates'){
   const bytes=await request.arrayBuffer();if(bytes.byteLength>5000000)return new Response('Too Large',{status:413});const t=JSON.parse(new TextDecoder().decode(bytes));if(t.version!==1||defaultSources.some(s=>!t.galleries?.[s.slug]))return new Response('Invalid template',{status:400});await env.EXPEDITIONS.put('refresh/templates.json',bytes);return json({stored:true,bytes:bytes.byteLength});
  }
  return new Response('Not Found',{status:404});
 }
};
