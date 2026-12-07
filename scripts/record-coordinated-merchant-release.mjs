// Record only reviewed Merchant/build changes, preserving unrelated working files.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {XMLParser} from 'fast-xml-parser';
const root=process.cwd(),dir='tmp/merchant-coordinated',release=path.join(dir,'release');
const docs='docs/merchant-shared-release-2026-12-07';
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const git=(args,env={},input)=>execFileSync('git',args,{env:{...process.env,...env},input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
const commits=read('tmp/merchant-change-sets/commits.json'),manifest=read(dir+'/checkout-manifest.json');
assert.equal(git(['rev-parse','HEAD']),commits.base);
assert.equal(git(['diff','--cached','--name-only']),'','Preserve staged user changes');
for(const file of manifest.files.filter(file=>file.startsWith('src/')||file==='netlify.toml'||file.startsWith('netlify/edge-functions/'))) {
 if(file.endsWith('merchantRouting.generated.js'))continue;
 assert.equal(fs.readFileSync(file,'utf8').replaceAll('\r\n','\n'),fs.readFileSync(path.join(release,file),'utf8').replaceAll('\r\n','\n'),'Source/artifact mismatch: '+file);
}
const full=read(release+'/.netlify/merchant-catalog-validation.json'),hosted=read(dir+'/preview-hosted-validation.json'),rollback=read(dir+'/rollback-validation.json');
assert.ok(full.passed&&hosted.passed&&rollback.passed);
const parser=new XMLParser({parseTagValue:false,ignoreAttributes:false});
const old=parser.parse(fs.readFileSync(docs+'/archive/google-merchant-feed.production.xml','utf8')).rss.channel.item;
const current=parser.parse(fs.readFileSync(release+'/public/google-merchant-feed.xml','utf8')).rss.channel.item;
const map=new Map(old.map(item=>[item['g:id'],item]));
const offers=current.map(item=>({id:item['g:id'],groupId:item['g:item_group_id'],before:map.get(item['g:id'])['g:link'],after:item['g:link'],price:item['g:price'],availability:item['g:availability']}));
fs.writeFileSync(docs+'/offer-migration.json',JSON.stringify(offers,null,2)+'\n');
for(const [from,to] of [[release+'/.netlify/merchant-catalog-validation.json','full-catalog-validation.json'],[dir+'/preview-hosted-validation.json','hosted-validation.json'],[dir+'/rollback-validation.json','rollback-validation.json'],[dir+'/hosted-redirects-2.json','hosted-redirects.json']])fs.copyFileSync(from,docs+'/'+to);
fs.copyFileSync('tmp/shared-products/pilot-manifest.json',docs+'/representative-offers.json');
const plan={preparedAt:new Date().toISOString(),status:'Validated; production publication follows source archival',siteId:'0849dde2-1b6e-4016-b0f4-1d609f1b8283',
 knownGood:{tag:'merchant-known-good-2026-12-07',branch:'recovery/merchant-static-print-2026-12-07',commit:'0234f7fe0065676b99fe51382017c1f1adca719f',deploy:'6b16df2fbebaa8b4fbe9e906',archive:'archive/google-merchant-feed.production.xml'},
 validation:full,hostedValidation:hosted,rollbackValidation:rollback,
 feedPolicy:'8108 published IDs and every feed field except landing link preserved. 1045 additional eligible variants validated but not newly published. Expeditions and archives excluded.',
 canonicalPolicy:'One clean chapter canonical per artwork family. All query selections canonicalize to that chapter. All variant Product/Offer information present in initial HTML. Feed links directly select the advertised variant. Canonical sitemap and internal artwork references use the clean chapter.',
 redirects:'9153 historical print paths covered by 52 gallery patterns and 45 linked-family exceptions; existing edge handler preserves arbitrary attribution. 3088 legacy sketch paths go directly to chapter query URLs. Permanent 301, no intermediate print page. No new edge route.',
 deployment:['Publish reviewed source commits with [skip netlify] to prevent automatic competing builds.','Publish the already validated isolated release artifact with explicit Netlify --cwd, --no-build and --prod. Website, feed, redirects, edge bundle and sitemaps activate as one deployment.','Verify production feed, redirects, initial HTML, browser selection/cart, and real photographs. Record the actual production deployment ID.'],
 rollback:{readyArtifact:'tmp/merchant-coordinated/rollback',preserves:'Independent build optimizations and modal selection fix, plus nonredirecting query compatibility for browsers with cached permanent redirects.',freshData:'Use current release source and authoritative product data, not stale archive XML. In an isolated checkout set K4_MERCHANT_ARCHITECTURE=legacy, K4_MERCHANT_RECOVERY=1 and K4_MERCHANT_QUERY_COMPAT=1. Run gen:master-data, node scripts/prepare-merchant-release.mjs, then node scripts/build-local-fast.mjs. Current-data recovery regenerates old feed links/prices/availability and physical variant HTML together; validates legacy architecture. Explicit environment override is required because production netlify.toml defaults to shared.',publish:'From repository root run node node_modules/netlify-cli/bin/run.js deploy --cwd <absolute-recovery-checkout> --no-build --dir=<absolute-recovery-checkout>/dist --site=0849dde2-1b6e-4016-b0f4-1d609f1b8283 --prod. Never deploy another checkout without --cwd. Preserve the complete corresponding edge/functions artifact.',source:'Revert the architecture commit separately; A and B remain. Restore legacy mode, regenerate route maps and current feed with the same recovery flags. Keep query compatibility during cached-301 transition.',limitations:'Cached 301 responses cannot be recalled immediately. Restored Merchant approval requires Google recrawling and reevaluation. Republishing the old Netlify deployment is an emergency snapshot fallback, not a current-data rollback.'},
 monitoring:{owner:'Wayne',checks:['Merchant Center feed processing completion and affected IDs','Per-offer last crawl, approval/disapproval, landing URL, price and availability','Account-level diagnostics and issue trends'],decision:'Investigate a small number of failures as transient crawl issues or individual data discrepancies first. Roll back for confirmed architecture-wide rejection or material purchasing failure, not automatically for a handful of products.',timing:'Prior feed migration recovered within 48 hours; this is historical context, not a guaranteed review window.',stats:'Stats inspection notices are supporting evidence of visits, not proof of Merchant acceptance.'},
 buildPerformance:{controlled:'docs/build-controlled-benchmark-2026-12-07.json',preservation:'docs/build-controlled-preservation-2026-12-07.json',finding:'Complete build averages approximately 382.5s baseline versus 265.1s optimized (31% faster), retaining all generators/guards. Randomized existing hero/preview images prevent byte-identical whole output; commercial schemas, routes, canonicals, titles and sitemap membership preserved.',hardware:'i9-14900KS: 24 cores/32 threads, 96GB RAM, NVMe; single-thread transforms and file/Git operations dominate. 12GB heap, UV16, Astro8 measured 261.5s; small improvement within noise. No hardware/BIOS changes. Batched sitemap Git lookup remains measured proof, not adopted.'},
 servingInventory:{publicChapters:'Physical HTML and data files from CDN, zero new rendering-function invocations.',merchantRedirects:'Existing Netlify edge route patterns unchanged. 301 cache max-age=86400; no new Cloudflare Worker or new Netlify function. Existing edge daily volume not measured.',ssr:[{lane:'Transactional cart quote',routes:['/api/cart/quote'],cache:'no-store',invocations:'One per quote request; daily traffic not measured.'},{lane:'Existing live admin lane',routes:['/admin/GalleryDataSwapper','/admin/gallerydataswapper','/admin/print/certificate/:certificateId','/admin/print/certificate/:certificateid'],cache:'Existing live data and write policies retained; no new cache policy.',invocations:'Wayne-only; measured daily budget unavailable. No added routes or work.'}],other:'Existing transactional/API functions and Expedition live freshness/photo delivery preserved. No new schedule, SSR route, function-first loader or public short-TTL data.'}};
fs.writeFileSync(docs+'/release-plan.json',JSON.stringify(plan,null,2)+'\n');
const files=new Map(manifest.files.map(file=>[file,file]));
for(const file of ['scripts/build-coordinated-merchant.mjs','scripts/full-merchant-catalog.test.mjs','scripts/verify-hosted-merchant.mjs','scripts/record-coordinated-merchant-release.mjs','scripts/verify-merchant-change-separation.mjs','scripts/prepare-merchant-change-sets.mjs','scripts/create-merchant-review-commits.mjs'])files.set(file,file);
function addDirectory(directory){for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const file=directory+'/'+entry.name;if(entry.isDirectory())addDirectory(file);else files.set(file,file);}}
addDirectory(docs);addDirectory('scripts/poc/shared-products');
for(const file of ['docs/merchant-change-separation-2026-12-07.json','docs/merchant-full-release-browser-2026-12-07.json','docs/build-controlled-benchmark-2026-12-07.json','docs/build-controlled-output-comparison-2026-12-07.json','docs/build-controlled-preservation-2026-12-07.json','docs/build-git-batch-proof-2026-12-07.json','docs/build-workstation-hardware-2026-12-07.json'])files.set(file,file);
const generated=['public/google-merchant-feed.xml','public/_redirects','public/product-sitemap.xml','public/merchant-release.json','public/merchant-canonical-paths.json','public/merchant-catalog-revisions.json','netlify/edge-functions/_shared/merchantRouting.generated.js'];
for(const file of generated)files.set(file,path.join(release,file));
const index=path.resolve(dir,'architecture-commit-index');assert.ok(!fs.existsSync(index));const env={GIT_INDEX_FILE:index};
git(['read-tree',commits.modalOnBuildPerformance],env);
for(const [file,source]of files){const blob=git(['hash-object','-w','--stdin'],{},fs.readFileSync(source));git(['update-index','--add','--cacheinfo','100644,'+blob+','+file],env);}
const sha=git(['commit-tree',git(['write-tree'],env),'-p',commits.modalOnBuildPerformance],{},'Serve Merchant variants through shared static chapter ProductGroups [skip netlify]\n\nPreserve feed IDs and commercial data, selection through cart, canonical chapters and direct permanent compatibility redirects. Archive and validate full-catalog recovery.\n');
git(['update-ref','refs/heads/release/merchant-shared-chapters-2026-12-07',sha,commits.modalOnBuildPerformance]);
// Fast-forward source without checking out or overwriting unrelated working files.
git(['update-ref','refs/heads/main',sha,commits.base]);git(['read-tree',sha]);
for(const file of generated)fs.copyFileSync(path.join(release,file),file);
fs.writeFileSync(dir+'/release-commit.json',JSON.stringify({...commits,architecture:sha,sourceFiles:files.size,unrelatedWorkingFilesPreserved:true},null,2)+'\n');
console.log(JSON.stringify({architecture:sha,sourceFiles:files.size,mainFastForwarded:true}));
