// Narrow prebuilt production repair. Invoke only after explicit user approval.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {finished} from 'node:stream/promises';
import {getToken} from '../node_modules/netlify-cli/dist/utils/command-helpers.js';
assert.ok(process.argv.includes('--approved-production-expedition-repair'),'Explicit production repair approval is required');
const root=process.cwd(),read=file=>JSON.parse(fs.readFileSync(file));
const prepared=read('docs/expedition-runtime-repair-prepared-2026-11-30.json'),qa=read('docs/expedition-runtime-repair-verification-2026-11-30.json');
assert.equal(qa.passed,true);assert.ok(Date.parse(qa.checkedAt)>Date.parse(prepared.preparedAt));
assert.ok(qa.rows.filter(row=>row.checkout.includes('repair-verified')).every(row=>row.imageCount===24));
const repair=prepared.repairDirectory,baseline=path.join(root,'tmp/merchant-feed-flip-preview');
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function compare(directory){for(const entry of fs.readdirSync(path.join(baseline,directory),{withFileTypes:true})){
 const relative=path.join(directory,entry.name),source=path.join(baseline,relative);
 if(fs.statSync(source).isDirectory())compare(relative);else assert.equal(digest(path.join(repair,relative)),digest(source),'Production public file changed: '+relative);
}}
compare('dist');
for(const patch of prepared.patched.filter(patch=>patch.checkout.includes('repair-verified'))){
 const content=fs.readFileSync(path.join(repair,patch.file),'utf8');assert.ok(content.includes(patch.after));
 assert.equal(content.replace(patch.after,patch.before),fs.readFileSync(path.join(baseline,patch.file),'utf8'),'Only runtime key lookup may change');
}
// Relocate the build root only; keep the production routes and headers intact.
const config=path.join(repair,'netlify.toml'),old=fs.readFileSync(config,'utf8');
const next=old.replaceAll(baseline.replaceAll('\\','/'),repair.replaceAll('\\','/'));
assert.equal(next.replaceAll(repair.replaceAll('\\','/'),baseline.replaceAll('\\','/')),old);fs.writeFileSync(config,next);
const [token]=await getToken(),siteId='0849dde2-1b6e-4016-b0f4-1d609f1b8283';
async function current(){const r=await fetch('https://api.netlify.com/api/v1/sites/'+siteId,{headers:{Authorization:'Bearer '+token}});assert.ok(r.ok);return(await r.json()).published_deploy.id;}
assert.equal(await current(),prepared.productionDeployId,'Live site changed since repair preparation');
const output='tmp/image-migration/expedition-production-repair-deploy';
const stdout=fs.createWriteStream(output+'.json'),stderr=fs.createWriteStream(output+'.log');
const child=spawn(process.execPath,[path.join(root,'node_modules/netlify-cli/bin/run.js'),'deploy','--cwd',repair,'--no-build','--prod','--dir',path.join(repair,'dist'),'--site',siteId,'--message','Expedition repair only: read existing SmugMug key from function runtime','--json'],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
child.stdout.pipe(stdout);child.stderr.pipe(stderr);const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});await Promise.all([finished(stdout),finished(stderr)]);assert.equal(code,0);
const deployed=read(output+'.json');assert.equal(await current(),deployed.deploy_id);
const receipt={...deployed,deployedAt:new Date().toISOString(),previousProductionDeployId:prepared.productionDeployId,scope:'Expedition runtime key lookup only',publicFilesUnchanged:true,r2Released:false,carouselReleased:false,remoteBuildTriggered:false,credentialsTransferred:false};
fs.writeFileSync('docs/expedition-runtime-repair-deployment-2026-11-30.json',JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt,null,2));
