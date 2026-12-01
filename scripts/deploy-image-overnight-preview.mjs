// Prebuilt draft deploy only. There is deliberately no production option.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {finished} from 'node:stream/promises';
import {getToken} from '../node_modules/netlify-cli/dist/utils/command-helpers.js';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';
const root=process.cwd(),stage=path.join(root,'tmp/image-netlify-preview'),siteId='0849dde2-1b6e-4016-b0f4-1d609f1b8283';
const carousel = process.argv.includes('--hybrid-carousel');
const titleWrap = process.argv.includes('--civil-war-title');
const largeWebp = process.argv.includes('--large-webp');
const receiptName = largeWebp ? 'large-webp' : titleWrap ? 'civil-war-title' : carousel ? 'image-hybrid-carousel' : 'image-overnight';
const read=file=>JSON.parse(fs.readFileSync(file)), hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const build=read('docs/image-home-r2-build-2026-11-30.json');
for(const file of largeWebp ? ['docs/large-webp-local-2026-11-30.json','docs/image-chapter-acquisition-integration-2026-11-30.json'] : titleWrap ? ['docs/civil-war-title-break-2026-11-30.json'] : carousel ? ['docs/image-hybrid-carousel-local-2026-11-30.json'] : ['docs/doorway-delivery-local-2026-11-30.json','docs/image-chapter-acquisition-integration-2026-11-30.json']){
 const evidence=read(file);assert.equal(evidence.passed,true);assert.ok(Date.parse(evidence.checkedAt)>Date.parse(build.completedAt),'QA follows the final build');
}
if(!carousel&&!titleWrap&&!largeWebp)assert.ok(fs.statSync('docs/image-home-size-built-verification-2026-11-30.json').mtimeMs>Date.parse(build.completedAt));
if(titleWrap){const verified=read('docs/civil-war-title-break-2026-11-30.json');assert.equal(hash(verified.file),verified.afterSha256);}
assert.equal(read('src/data/imageDeliveryReady.json').enabled,false);assert.equal(read('src/data/imageDeliveryReady.json').acquisitionEnabled,false);
const preview=read(path.join(stage,'src/data/imageDeliveryReady.json'));assert.equal(preview.enabled,true);assert.equal(preview.acquisitionEnabled,true);
const publication=read('docs/merchant-feed-flip-2026-11-30/feed-publication.json');
assert.equal(hash(path.join(stage,'dist/google-merchant-feed.xml')),publication.feedSha256);
assert.equal(hash(path.join(stage,'dist/product-sitemap.xml')),publication.sitemapSha256);
assert.ok(fs.existsSync(path.join(stage,'dist/Western-Wall-Art/index.html')));
// Apply the test-service replacement to every image-proxy route, including
// unrelated administrative URLs that existed in older preview configurations.
const configFile=path.join(stage,'netlify.toml');
fs.writeFileSync(configFile,fs.readFileSync(configFile,'utf8').replaceAll('https://k4-image-proxy.wayneheim.workers.dev','https://k4-image-preview.wayneheim.workers.dev'));
for (const relative of ['public/_redirects','dist/_redirects']) {
 const file=path.join(stage,relative);
 fs.writeFileSync(file,fs.readFileSync(file,'utf8').split('\n').map(line=>/^\/__k4stats(?:\s|\/)/.test(line)?line.replace(/301!?\s*$/,'200!'):line).join('\n'));
}
const [token]=await getToken();
async function published(){const r=await fetch(`https://api.netlify.com/api/v1/sites/${siteId}`,{headers:{Authorization:'Bearer '+token}});assert.ok(r.ok);return(await r.json()).published_deploy.id;}
const expectedProduction=fs.existsSync('docs/expedition-runtime-repair-deployment-2026-11-30.json')?read('docs/expedition-runtime-repair-deployment-2026-11-30.json').deploy_id:'6b0d19e4b36a46869ae6a181';
const before=await published();assert.equal(before,expectedProduction);
const cf=createImageCloudflareClient(root),workerNames=['k4-image-proxy','k4-analytics'];
const versions=async()=>Object.fromEntries(await Promise.all(workerNames.map(async name=>[name,(await cf.json(`workers/scripts/${name}/deployments`)).result?.deployments?.[0]?.versions])));
const workersBefore=await versions();
const outputBase='tmp/image-migration/'+receiptName+'-preview-deploy';
const stdout=fs.createWriteStream(outputBase+'.json'),stderr=fs.createWriteStream(outputBase+'.log');
const child=spawn(process.execPath,[path.join(root,'node_modules/netlify-cli/bin/run.js'),'deploy','--cwd',stage,'--no-build','--dir',path.join(stage,'dist'),'--site',siteId,'--alias','image-r2-test-20261130','--message',largeWebp?'Test only: L WebP quality 75; XL/X2 JPEG; legacy JPEG fallback':titleWrap?'Test only: Civil War heading break after Themed':carousel?'Test only: medium WebP carousel previews and shorter desktop frame':'Test only: named R2 image delivery, genuine-view queue and image controls','--json'],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
child.stdout.pipe(stdout);child.stderr.pipe(stderr);
const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});await Promise.all([finished(stdout),finished(stderr)]);assert.equal(code,0);
const after=await published(),workersAfter=await versions();assert.equal(after,before);assert.deepEqual(workersAfter,workersBefore);
const receipt={deployedAt:new Date().toISOString(),...read(outputBase+'.json'),productionPromoted:false,remoteBuildTriggered:false,productionDeployBefore:before,productionDeployAfter:after,productionWorkers:workersAfter,productionWorkersUnchanged:true,readyImagesAtBuild:build.readyImages,eligibleImages:Object.keys(preview.eligibleImages).length,merchantFeedPreserved:true};
fs.writeFileSync('docs/'+receiptName+'-preview-deployment-2026-11-30.json',JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt,null,2));
