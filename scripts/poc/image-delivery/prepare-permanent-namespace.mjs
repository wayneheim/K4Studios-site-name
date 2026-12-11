// Read-only inventory. Writes local review artifacts, never R2 or serving config.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {build} from 'esbuild';
import {namedImagePlan} from '../../lib/named-image-plan.mjs';
import {validImageAsset} from '../../../cloudflare-worker/src/images/profiles.js';
import assert from 'node:assert/strict';

const root=process.cwd(),out=path.join(root,'tmp/permanent-image-delivery');await fs.mkdir(out,{recursive:true});
const plan=await namedImagePlan(root),db=new DatabaseSync('tmp/image-migration/registry.sqlite',{readOnly:true});
const rows=db.prepare('SELECT image_id,checksum,serial,state,assets FROM migration_images').all();db.close();
const ready=new Map(rows.filter(r=>r.state==='ready').map(r=>[r.image_id,{...r,assets:JSON.parse(r.assets)}]));
await build({entryPoints:['src/utils/imageProxy.js'],outfile:path.join(out,'url-builder.mjs'),bundle:true,platform:'node',format:'esm',define:{'import.meta.env':JSON.stringify({PUBLIC_IMAGE_R2_ENABLED:'true'})},logLevel:'silent'});
const {getSemanticImageUrl}=await import(pathToFileURL(path.join(out,'url-builder.mjs')).href);
const eligible=new Map(plan.images.map(i=>[i.id,i])),aliases=new Map(),unresolved=[],protectedReferences=new Map(),ignoredCandidates=[];
const publicSources=JSON.parse(await fs.readFile('public/image-manifest.json','utf8'));
const memberships=JSON.parse(await fs.readFile('src/data/imageIdMap.json','utf8'));
let observedPaths=[];
try{const pattern=String.raw`/img/(?:OG-|TW-|PN-|SD-)?i-[A-Za-z0-9-]+/(?:[sm]/)?[A-Za-z0-9._%-]+`;
observedPaths=[...new Set(execFileSync('rg',['--no-messages','--no-filename','--only-matching',pattern,'dist','--glob','*.html'],{encoding:'utf8',maxBuffer:64*1024*1024}).split(/\r?\n/).filter(Boolean))];}
catch(error){if(error.status!==1)throw error;}
const sourceBytes=new Map();
function register(imageId,slot,format,publicPath,reason){
 const k=publicPath.replace(/\/$/,'');if(aliases.has(k)){aliases.get(k).reasons.add(reason);return;}
 const image=eligible.get(imageId),record=ready.get(imageId);
 if(!image){unresolved.push({publicPath:k,imageId,slot,format,reason:'Observed published path outside current named-collection/Engrained eligibility'});return;}
 if(!record){unresolved.push({publicPath:k,imageId,slot,format,reason:'No ready local source record'});return;}
 const a=record.assets[slot];
 if(!a||!validImageAsset(a,imageId,record.checksum,slot,plan.profile)){unresolved.push({publicPath:k,imageId,slot,format,reason:'Source asset identity/profile invalid or incomplete'});return;}
 if(format==='webp')sourceBytes.set(a.key,a.bytes);
 aliases.set(k,{imageId,slot,format,publicPath:k,destinationKey:k.slice(1),checksum:record.checksum,serial:record.serial,reasons:new Set([reason]),publicationStatus:'Not prepared or physically verified in permanent public namespace',source:format==='webp'?{kind:'Existing private R2 derivative',key:a.key,sha256:a.sha256,bytes:a.bytes,width:a.width,height:a.height}:{kind:'JPEG projection required',url:image.sources[slot],estimatedInputBytes:a.inputBytes||null,expectedSha256:null},access:'Existing public S/M/L display only'});
}
for(const image of plan.images){
 for(const slot of ['s','m','l']){
  for(const format of ['webp','jpg'])register(image.id,slot,format,'/img/'+image.id+'/'+slot+'.'+format,'Stable compact compatibility alias');
  for(const gallery of image.galleries){
   const jpeg=getSemanticImageUrl(image.id,{galleryPath:'/'+gallery},slot,{format:'jpeg'}),p=new URL(jpeg,'https://www.k4studios.com').pathname;
   register(image.id,slot,'jpg',p,'Current gallery semantic URL builder');register(image.id,slot,'webp',p.replace(/\.jpe?g$/i,'.webp'),'Current gallery semantic URL builder');
  }
 }
}
for(const p of observedPaths){
 const m=p.match(/^\/img\/(?:(OG|TW|PN|SD)-)?(i-[A-Za-z0-9-]+)\/(?:(s|m)\/)?([^/]+)$/i);if(!m)continue;
 const id=m[2],tail=m[4],compact=tail.match(/^(s|m|l|xl|src|x2)(?:\.(jpe?g|webp))?$/i),slot=m[3]?.toLowerCase()||compact?.[1]?.toLowerCase()||'l',format=/\.webp$/i.test(tail)?'webp':'jpg';
 if((!m[3]&&!compact&&!/^[a-z0-9][a-z0-9-]*\.(?:jpe?g|webp)$/i.test(tail))||(m[3]&&!/\.(?:jpe?g|webp)$/i.test(tail))){ignoredCandidates.push(p);continue;}
 if(!['s','m','l'].includes(slot)){protectedReferences.set(p,{publicPath:p,imageId:id,slot,format,reason:'Keep existing larger/restricted-size protection; not admitted to public S/M/L projection'});continue;}
 register(id,slot,format,p,'Observed in current physical dist HTML');
}
const result=[...aliases.values()].sort((a,b)=>a.publicPath.localeCompare(b.publicPath)).map(a=>({...a,reasons:[...a.reasons]}));
for(const a of result){assert.ok(['s','m','l'].includes(a.slot));assert.equal(a.destinationKey,a.publicPath.slice(1));assert.ok(a.destinationKey.startsWith('img/'));if(a.source.key)assert.notEqual(a.destinationKey,a.source.key);}
const pilot=result.find(a=>a.publicPath==='/img/i-gJ9dPt9/s/the-pack-horse-western-cowboy-art.webp');assert.equal(pilot?.source.sha256,'5eca173012603a4912284acfd06c346e7d6e2de627d18a2fbb1267f857ea62a1');
const unresolvedGroups=[...new Set(unresolved.map(a=>a.imageId))].map(id=>({imageId:id,paths:unresolved.filter(a=>a.imageId===id).length,hasExistingPublicSource:!!publicSources[id],memberships:memberships[id]||[],hasLocalReadyRecord:ready.has(id),classification:publicSources[id]?'Existing auxiliary public source, outside current eligible collection plan':ready.has(id)?'Prepared source outside current eligibility; confirm publication intent':'No matching source record; review candidate/placeholder, do not enroll automatically'}));
await fs.writeFile(path.join(out,'compatibility-holds.json'),JSON.stringify({unresolvedGroups,protectedReferences:[...protectedReferences.values()],ignoredCandidates},null,2)+'\n');
const bytes=JSON.stringify({version:1,status:'Preparation only; no permanent public objects written; no serving changes',generatedAt:new Date().toISOString(),aliases:result,unresolved,protectedLegacyReferences:[...protectedReferences.values()]},null,2)+'\n';
await fs.writeFile(path.join(out,'namespace-manifest.json'),bytes);
const webp=result.filter(a=>a.format==='webp'),jpeg=result.filter(a=>a.format==='jpg'),inPlanReady=plan.images.filter(i=>ready.has(i.id));
const summary={reviewDate:'2026-12-09',generatedAt:new Date().toISOString(),status:'Read-only permanent namespace preparation; NOT an activation-ready publication',currentEligibleImages:plan.images.length,eligibleLocalReadyRecords:inPlanReady.length,allLocalReadyRecords:ready.size,readyRecordsOutsideCurrentEligiblePlan:ready.size-inPlanReady.length,currentNonEngrainedCollectionImages:plan.images.filter(i=>i.galleries.some(g=>g.startsWith('Galleries/'))).length,engrainedOnlyImages:plan.images.filter(i=>!i.galleries.some(g=>g.startsWith('Galleries/'))).length,observedDistinctPublishedImgPaths:observedPaths.length,plannedPublicAliases:result.length,webpAliases:webp.length,jpegAliases:jpeg.length,webpUniqueSourceObjects:sourceBytes.size,webpUniqueSourceBytes:[...sourceBytes.values()].reduce((a,b)=>a+(b||0),0),webpProjectedAliasBytes:webp.reduce((a,b)=>a+(b.source.bytes||0),0),jpegProjectedAliasBytesEstimate:jpeg.reduce((a,b)=>a+(b.source.estimatedInputBytes||0),0),jpegAliasesWithoutByteEstimate:jpeg.filter(a=>!a.source.estimatedInputBytes).length,unresolvedObservedPaths:unresolved.filter(a=>a.reason.startsWith('Observed')).length,invalidOrMissingSourceAliases:unresolved.filter(a=>!a.reason.startsWith('Observed')).length,largerProtectedObservedReferences:protectedReferences.size,unresolvedImageKeys:[...new Set(unresolved.map(a=>a.imageId))],manifest:'tmp/permanent-image-delivery/namespace-manifest.json',manifestSha256:crypto.createHash('sha256').update(bytes).digest('hex'),manifestBytes:Buffer.byteLength(bytes),physicalNamespaceObjectsVerified:0,cloudObjectWrites:0,newPublicExposure:0,newImageHttpRequests:0,knownLimits:['Inventory uses current eligible leaf datasets, existing local ready snapshot and physical dist HTML; not a live provider rescan','Observed existing aliases retained; complete historical URL coverage requires prior publication/access history reconciliation before activation','JPEG projections are planned from existing source URLs; not yet acquired or hash/dimension verified','Large/restricted references are explicit holds; do not bypass their existing controls','No public bucket created and no source bucket exposed; no route/rules/Worker/site changes','Source catalog readiness does not mean public alias namespace is already populated'],cutoverReady:false};
summary.unresolvedGroups=unresolvedGroups;summary.ignoredNonRouteCandidates=ignoredCandidates.length;summary.uniqueJpegSourceUrls=new Set(jpeg.map(a=>a.source.url).filter(Boolean)).size;
await fs.writeFile('docs/permanent-delivery-namespace-preparation-2026-12-09.json',JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary,null,2));
