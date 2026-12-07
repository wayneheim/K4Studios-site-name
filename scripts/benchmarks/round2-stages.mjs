import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
const root=process.cwd(),source=path.resolve('tmp/build-round2/source'),directory=path.resolve('tmp/build-round2/stages');fs.mkdirSync(directory,{recursive:true});
const revision=fs.readFileSync('tmp/build-round2/source-revision.txt','utf8').trim();
const env={...process.env,GIT_DIR:path.join(root,'.git'),GIT_WORK_TREE:source,GIT_OPTIONAL_LOCKS:'0',K4_MERCHANT_ARCHITECTURE:'shared',PUBLIC_K4_COMMERCE_API_BASE:'https://k4-commerce-live.wayneheim.workers.dev'};
const results=[];
function version(file,optimized){const target=path.join(source,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,optimized?fs.readFileSync(file):execFileSync('git',['show',revision+':'+file]));}
function run(label,args){const at=performance.now(),result=spawnSync(process.execPath,args,{cwd:source,env,encoding:'utf8',windowsHide:true,maxBuffer:20*1024*1024});const row={label,seconds:(performance.now()-at)/1000,status:result.status,stdout:result.stdout,stderr:result.stderr};results.push(row);console.log(JSON.stringify(row));assert.equal(result.status,0,label);return row;}
version('scripts/lib/sitemap-file-timestamps.mjs',false);
run('git-original',['scripts/generate-sitemap-data.mjs']);
const before=JSON.parse(fs.readFileSync(path.join(source,'.netlify/sitemap-attribution.json')));
version('scripts/lib/sitemap-file-timestamps.mjs',true);
run('git-batched',['scripts/generate-sitemap-data.mjs']);
const after=JSON.parse(fs.readFileSync(path.join(source,'.netlify/sitemap-attribution.json')));assert.deepEqual(after,before,'Every timestamp and attribution must remain identical');
version('scripts/audit-canonical-host.mjs',false);run('audit-original',['scripts/audit-canonical-host.mjs']);
version('scripts/lib/canonical-host-audit.mjs',true);version('scripts/audit-canonical-host.mjs',true);run('audit-optimized',['scripts/audit-canonical-host.mjs']);
version('scripts/finalize-shared-merchant.mjs',false);run('finalizer-original',['--input-type=module','-e',"import {finalizeSharedMerchant} from './scripts/finalize-shared-merchant.mjs';await finalizeSharedMerchant();"]);
version('scripts/finalize-shared-merchant.mjs',true);run('finalizer-selective',['--input-type=module','-e',"import {finalizeSharedMerchant} from './scripts/finalize-shared-merchant.mjs';await finalizeSharedMerchant();"]);
fs.writeFileSync('tmp/build-round2/stage-results.json',JSON.stringify({results,timestampAttributionExactlyEqual:true,sourceRevision:revision,limitations:'Warm stage-only comparisons, one sample per version; full-build repetitions are recorded separately.'},null,2)+'\n');
// Preserve the interrupted fast run: every canonical stage passed, but its
// old wrapper rejected a byte-only feed reserialization. Never label it a pass.
for(const [from,to]of [['dist','dist'],['.netlify','netlify']])fs.renameSync(path.join(source,from),path.resolve('tmp/build-round2/shared-fast-baseline',to));
