// Report only: no image retrievals, healing, conversion, upload or route changes.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {build} from 'esbuild';
import {namedImagePlan} from './lib/named-image-plan.mjs';
import {inventoryArtworkReferences} from './lib/artwork-reference-inventory.mjs';
import {comparePhysicalAssets,listPhysicalObjects} from './lib/image-reconciliation.mjs';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';
import {nativeImageBuildPolicy} from './lib/native-image-build-policy.mjs';

const root=process.cwd(),dir=path.join(root,'.netlify/image-reconciliation');await fs.mkdir(dir,{recursive:true});
const plan=await namedImagePlan(root,{includePictureShows:true});
await build({entryPoints:['src/utils/imageProxy.js','src/utils/imageProxyCore.js'],outdir:dir,bundle:true,platform:'node',format:'esm',outExtension:{'.js':'.mjs'},define:{'import.meta.env':JSON.stringify({PUBLIC_IMAGE_R2_ENABLED:'true'})},logLevel:'silent'});
const {getSemanticImageUrl}=await import(pathToFileURL(path.join(dir,'imageProxy.mjs')).href);
const {getProxySrc}=await import(pathToFileURL(path.join(dir,'imageProxyCore.mjs')).href);
const inventory=await inventoryArtworkReferences(root,{plan,semanticBuilder:getSemanticImageUrl,compactBuilder:getProxySrc});
let physical, registrySnapshot;
if(process.argv.includes('--live')) {
 const client=createImageCloudflareClient(root),objects=[];let requests=0;
 for(const prefix of ['webp/','display/','registry/']){
  const page=await listPhysicalObjects(client,'k4-images',prefix);objects.push(...page.objects);requests+=page.requests;
 }
 physical={checkedAt:new Date().toISOString(),bucket:'k4-images',requests,objects};
 await fs.writeFile(path.join(dir,'physical.json'),JSON.stringify(physical));
} else if(process.argv.includes('--build-snapshot')) {
 try{
  const buildResult=JSON.parse(await fs.readFile(path.join(dir,'build-result.json'),'utf8'));
  if(buildResult.status==='unverified')throw Error('Current build did not verify R2');
  physical=JSON.parse(await fs.readFile(path.join(dir,'physical.json'),'utf8'));
  registrySnapshot=JSON.parse(await fs.readFile(path.join(dir,'registry.snapshot.json'),'utf8'));
 }catch{
  if(nativeImageBuildPolicy(root).enabled)throw Error('Native publication blocked: verified build inventory absent');
  await fs.writeFile(path.join(dir,'references.json'),JSON.stringify(inventory.references,null,2)+'\n');
  await fs.writeFile(path.join(dir,'report.json'),JSON.stringify({status:'references-only; physical R2 unverified',distinctPublicPaths:inventory.references.length,channels:inventory.channels},null,2)+'\n');
  console.warn('[images] WARNING Reference audit complete; physical R2 verification unavailable. Worker delivery retained.');process.exit(0);
 }
} else {
 const arg=process.argv.find(a=>a.startsWith('--physical='));
 if(!arg)throw Error('Use --live or --physical=<physical-listing.json>; registry flags alone are not accepted');
 physical=JSON.parse(await fs.readFile(arg.slice(11),'utf8'));
}
let rows;
if(registrySnapshot)rows=new Map(Object.entries(registrySnapshot).filter(([,p])=>p?.active).map(([id,p])=>[id,{image_id:id,checksum:p.active.checksum,serial:p.active.serial,assets:JSON.stringify(p.active.assets)}]));
else{
 const db=new DatabaseSync(path.join(root,'tmp/image-migration/registry.sqlite'),{readOnly:true});
 rows=new Map(db.prepare('SELECT image_id,checksum,serial,assets,state FROM migration_images').all().map(r=>[r.image_id,r]));db.close();
}
const expected=plan.images.flatMap(image=>{const row=rows.get(image.id);return row?.assets?Object.entries(JSON.parse(row.assets)).map(([size,asset])=>({imageKey:image.id,size,checksum:row.checksum,serial:row.serial,...asset})):[];});
const diff=comparePhysicalAssets(expected,physical.objects);
const native=inventory.references.filter(r=>r.classification==='native-candidate');
const publicObjects=new Set(native.map(r=>'img/'+r.imageKey+'/'+r.size+'.webp'));
const report={generatedAt:new Date().toISOString(),physicalCheckedAt:physical.checkedAt,registryBasis:(registrySnapshot?'Build live R2 registry snapshot':'Verified local registry snapshot')+'; physical object existence, size and recorded MIME; not a new full-byte/hash or source watermark audit',eligibleImages:plan.images.length,
 expectedPrivateDerivatives:expected.length,presentPrivateDerivatives:diff.present.length,missingPrivateDerivatives:diff.missing,mismatchedPrivateDerivatives:diff.mismatched,
 imagesWithoutRegistry:plan.images.filter(i=>!rows.get(i.id)?.assets).map(i=>i.id),
 distinctPublicPaths:inventory.references.length,channels:inventory.channels,scanned:inventory.scanned,dynamicConsumers:inventory.dynamicConsumers,
 nativeCandidatePaths:native.length,requiredCompactPublicWebps:publicObjects.size,
 publicNamespace:{status:'Not activated or populated; private revision keys are not public aliases',eligibleSizes:['s','m'],protectedSizes:['l','xl','src','x2'],semanticUrlsRequireInternalRewrite:true},
 outsideEligiblePaths:inventory.references.filter(r=>r.classification==='outside-eligible-catalog'),systemPlaceholderPaths:inventory.references.filter(r=>r.classification==='system-placeholder').length,
 externalSmugMugPathsRetained:inventory.references.filter(r=>r.classification==='external-source-retained').length,
 expeditionExternalPathsRetained:inventory.references.filter(r=>r.external&&r.expeditionReference).length,
 physicalListingRequests:physical.requests,cloudWrites:0,conversions:0,smugMugRetrievals:0,workerRequests:0,productionChanges:0,
 evidence:'docs/www-native-canary-stage-results-2026-12-09.json',expeditions:'Unchanged direct SmugMug delivery; not enrolled by this inventory'};
await fs.writeFile(path.join(dir,'references.json'),JSON.stringify(inventory.references,null,2)+'\n');
await fs.writeFile(path.join(dir,'report.json'),JSON.stringify(report,null,2)+'\n');
const summary={...report,missingPrivateDerivatives:diff.missing.length,mismatchedPrivateDerivatives:diff.mismatched.length,outsideEligiblePaths:report.outsideEligiblePaths.length,dynamicConsumers:inventory.dynamicConsumers.length,report:'.netlify/image-reconciliation/report.json'};
await fs.writeFile('docs/image-reconciliation-counts-2026-12-09.json',JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));
