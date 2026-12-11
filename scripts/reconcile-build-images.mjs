import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {namedImagePlan} from './lib/named-image-plan.mjs';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';
import {listPhysicalObjects} from './lib/image-reconciliation.mjs';
import {reconcileImageBuild} from './lib/reconcile-image-build.mjs';
import {currentImageReady} from '../cloudflare-worker/src/images/acquisition.js';
import {readRegistrySnapshot} from './lib/image-registry-snapshot.mjs';
import {nativeImageBuildPolicy} from './lib/native-image-build-policy.mjs';

const root=process.cwd(),dir=path.join(root,'.netlify/image-reconciliation');await fs.mkdir(dir,{recursive:true});
const started=Date.now();
const activation=nativeImageBuildPolicy(root),native=activation.enabled;
const mode=process.env.K4_IMAGE_RECONCILE||'heal';
if(!['report','heal'].includes(mode))throw Error('Unknown image reconciliation mode');
// Until cutover, leave the functioning Worker deployment usable on CI hosts
// without a private R2 identity. Native activation makes this check mandatory.
const authFile=process.env.APPDATA&&path.join(process.env.APPDATA,'xdg.config/.wrangler/config/default.toml');
const hasAuth=!!process.env.K4_IMAGE_RECONCILE_TOKEN||(authFile&&await fs.access(authFile).then(()=>true,()=>false));
if(!hasAuth){
 const warning=native?'Native publication blocked: this build host has no R2 authentication. Use the approved local verified build workflow.':'Physical R2 reconciliation unavailable: this build host has no configured R2 authentication. Existing Worker delivery retained.';
 await fs.writeFile(path.join(dir,'build-result.json'),JSON.stringify({status:'unverified',warning,nativeAllowed:false},null,2)+'\n');
 if(native)throw Error(warning);console.warn('[images] WARNING '+warning);process.exit(0);
}
if(native){
 // Activation remains closed until the permanent namespace, security rules,
 // protected-size routing and authenticated publisher have been verified.
 if(activation.namespaceVerified!==true||activation.bucket!=='k4-public-display')throw Error('Native publication blocked: permanent delivery namespace has not been verified');
}
const client=createImageCloudflareClient(root,{apiToken:process.env.K4_IMAGE_RECONCILE_TOKEN}),plan=await namedImagePlan(root,{includePictureShows:true}),objects=[];
let listRequests=0,registryReads=0;
for(const prefix of ['webp/','display/','registry/']){
 const page=await listPhysicalObjects(client,'k4-images',prefix);objects.push(...page.objects);listRequests+=page.requests;
}
const physicalCheckedAt=new Date().toISOString();
const cacheDir=path.join(dir,'registry');
const listed=new Map(objects.filter(o=>o.key.startsWith('registry/')).map(o=>[o.key,o]));
const suffix=key=>'r2/buckets/k4-images/objects/'+key.split('/').map(encodeURIComponent).join('/');
const getPointer=async imageKey=>{
 const response=await client.request(suffix('registry/'+imageKey+'.json'));
 return response.status===404?null:response.json();
};
// Persist ETag-keyed private registry snapshots. Changed revisions are fetched
// independently of Astro data, preserving replacement without a site publish.
const snapshot=await readRegistrySnapshot({images:plan.images,listed,cacheDir,readPointer:getPointer,onProgress:reads=>console.log('[images] registry snapshots read '+reads)});
const registry=snapshot.registry;registryReads=snapshot.reads;
const issues=[],counts={conversions:0,smugMugRetrievals:0};
await fs.writeFile(path.join(dir,'physical.json'),JSON.stringify({checkedAt:physicalCheckedAt,bucket:'k4-images',requests:listRequests,objects}));
await fs.writeFile(path.join(dir,'registry.snapshot.json'),JSON.stringify(registry));
const persist=async result=>{
 issues.push(result);await fs.writeFile(path.join(dir,'build-result.json'),JSON.stringify({mode,native,seconds:(Date.now()-started)/1000,listRequests,registryReads,...counts,phases:issues},null,2)+'\n');
 if(result.phase==='before-repair')console.log('[images] BEFORE REPAIR '+JSON.stringify({required:result.expected,present:result.present,gaps:result.gaps.length}));
};
const workerFallback=async({imageKey,size})=>{
 const pointer=await getPointer(imageKey),source=pointer?.source?.urls?.[size];
 if(!source)return {verified:false};
 const {displayUrl}=await import('../cloudflare-worker/src/images/cloud/smugmug.js');
 try{
  const url=displayUrl(source,imageKey),response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000)});counts.smugMugRetrievals++;
  if(!response.ok){await response.body?.cancel();return {verified:false};}
  const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>10*1024*1024||bytes[0]!==255||bytes[1]!==216)return {verified:false};
  const {default:sharp}=await import('sharp'),info=await sharp(bytes).metadata(),asset=pointer?.active?.assets?.[size];
  return {verified:!!asset&&info.format==='jpeg'&&info.width===asset.width&&info.height===asset.height};
 }catch{return {verified:false};}
};
if(mode==='report'){
 const {comparePhysicalAssets}=await import('./lib/image-reconciliation.mjs');
 const expected=plan.images.flatMap(i=>Object.entries(registry[i.id]?.active?.assets||{}).map(([size,a])=>({...a,imageKey:i.id,size})));
 const diff=comparePhysicalAssets(expected,objects);
 await persist({phase:'before-repair',expected:plan.images.length*5,present:diff.present.length,gaps:[...diff.missing,...diff.mismatched],missingRegistries:plan.images.filter(i=>!currentImageReady(registry[i.id])).map(i=>i.id)});
 if(native&&(diff.present.length!==plan.images.length*5))throw Error('Native publication blocked by incomplete physical inventory');
 console.log('[images] Report only; zero conversions and zero SmugMug retrievals.');
}else{
 const result=await reconcileImageBuild({images:plan.images,objects,registry,persist,registryReady:currentImageReady,
  heal:async({imageKey})=>{
   const {healLocalImage}=await import('./lib/local-image-healer.mjs');
   const result=await healLocalImage({root,client,item:plan.images.find(i=>i.id===imageKey)});
   counts.conversions+=result.conversions;counts.smugMugRetrievals+=result.smugMugRetrievals;
  },
  verify:async({imageKey,size})=>{
   const pointer=await getPointer(imageKey),asset=pointer?.active?.assets?.[size];registry[imageKey]=pointer;
   if(!currentImageReady(pointer)||!asset)return false;
   const response=await client.request(suffix(asset.key));if(response.status===404)return false;
   const bytes=Buffer.from(await response.arrayBuffer());
   return bytes.length===asset.bytes&&crypto.createHash('sha256').update(bytes).digest('hex')===asset.sha256;
  },
  // Without a bounded source/byte verification, a speculative JPEG URL is not
  // a functioning fallback. Fail closed rather than claiming it works offline.
  workerFallback
 });
 if(native){
  const {reconcileNativeDisplayBuild}=await import('./lib/reconcile-native-display-build.mjs');
  const publicResult=await reconcileNativeDisplayBuild({root,client,images:plan.images,registry,persist,workerFallback});
  for(const [imageKey,sizes] of Object.entries(publicResult.fallbackSlots))result.fallbackSlots[imageKey]=[...new Set([...(result.fallbackSlots[imageKey]||[]),...sizes])];
  result.warnings.push(...publicResult.warnings);
 }
 const readinessFile=path.join(root,'src/data/imageDeliveryReady.json'),readiness=JSON.parse(await fs.readFile(readinessFile,'utf8'));
 // Existing build-imported readiness data already participates in the bundle;
 // no visitor fetch, delivery manifest, private asset key or new URL family.
 for(const [imageKey,entry] of Object.entries(readiness.images||{})){
  delete entry.workerFallbackSizes;
  if(result.fallbackSlots[imageKey])entry.workerFallbackSizes=result.fallbackSlots[imageKey];
 }
 for(const [imageKey,pointer] of Object.entries(registry))if(currentImageReady(pointer)){
  const prior=readiness.images[imageKey]||{};
  readiness.images[imageKey]={...prior,checksum:pointer.active.checksum,variants:Object.fromEntries(Object.entries(pointer.active.assets).map(([size,a])=>[size,{width:a.width,height:a.height,format:a.key.endsWith('.webp')?'webp':'jpeg',...(a.quality?{quality:a.quality}:{})}])),...(result.fallbackSlots[imageKey]?{workerFallbackSizes:result.fallbackSlots[imageKey]}:{})};
 }
 await fs.writeFile(readinessFile,JSON.stringify(readiness,null,2)+'\n');
 await fs.writeFile(path.join(dir,'registry.snapshot.json'),JSON.stringify(registry));
 if(result.missingBefore){
  const refreshed=[];for(const prefix of ['webp/','display/','registry/']){const page=await listPhysicalObjects(client,'k4-images',prefix);refreshed.push(...page.objects);listRequests+=page.requests;}
  await fs.writeFile(path.join(dir,'physical.json'),JSON.stringify({checkedAt:new Date().toISOString(),bucket:'k4-images',requests:listRequests,objects:refreshed}));
 }
 for(const warning of result.warnings)console.warn('[images] WARNING '+JSON.stringify(warning));
}
