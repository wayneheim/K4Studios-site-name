// Upload the reviewed, locally built artifact as a draft. Never promote production.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {finished} from 'node:stream/promises';

const root=process.cwd();
const checkout=path.join(root,'tmp/merchant-feed-flip-preview');
const evidenceDir=path.join(root,'docs/merchant-feed-flip-2026-11-30');
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const scout=readJson(path.join(evidenceDir,'normal-cart-artifact-verification.json'));
const browser=readJson(path.join(evidenceDir,'normal-cart-browser-verification.json'));
const build=readJson(path.join(evidenceDir,'normal-cart-build.json'));
if(scout.gate!=='PASS'||!browser.passed||scout.uiMode!=='normal-cart'||browser.uiMode!=='normal-cart')throw Error('Normal-cart artifact and browser checks must pass before draft upload');
if(browser.buildCompletedAt!==build.completedAt||new Date(scout.generatedAt)<new Date(build.completedAt))throw Error('Verification must cover the current build');
for(const [file,expected] of Object.entries(build.sourceHashes)){
 if(hash(path.join(root,file))!==expected||hash(path.join(checkout,file))!==expected)throw Error('Source changed after the verified build: '+file);
}
if(scout.inputs.candidateSha256!==hash(path.join(evidenceDir,'candidate/google-merchant-feed.xml')))throw Error('Candidate changed after verification');
if(hash(path.join(checkout,'dist/google-merchant-feed.xml'))!==scout.inputs.archiveSha256)throw Error('Bridge draft must keep the archived public feed unchanged');
if(readJson(path.join(checkout,'src/data/imageDeliveryReady.json')).enabled)throw Error('Image delivery activation is outside this rollout');
const guard=spawnSync(process.execPath,['scripts/assert-ssr-deploy-artifact.mjs'],{cwd:checkout,windowsHide:true,encoding:'utf8'});
if(guard.status!==0)throw Error('Deployment artifact guard failed: '+guard.stdout+guard.stderr);
console.log(guard.stdout.trim());
const stdout=fs.createWriteStream(path.join(root,'tmp/merchant-feed-preview-deploy.json'));
const stderr=fs.createWriteStream(path.join(root,'tmp/merchant-feed-preview-deploy.log'));
const child=spawn(process.execPath,[path.join(root,'node_modules/netlify-cli/bin/run.js'),'deploy','--cwd',checkout,'--no-build','--dir',path.join(checkout,'dist'),'--site','0849dde2-1b6e-4016-b0f4-1d609f1b8283','--message','Restore normal cart; remove extra Merchant menu; static bridge retained; feed unchanged','--json'],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
child.stdout.pipe(stdout);child.stderr.pipe(stderr);
const status=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});
await Promise.all([finished(stdout),finished(stderr)]);
if(status!==0)throw Error('Draft deployment failed; inspect tmp/merchant-feed-preview-deploy.log');
const raw=fs.readFileSync(path.join(root,'tmp/merchant-feed-preview-deploy.json'),'utf8');
const result=JSON.parse(raw);
const receipt={deployedAt:new Date().toISOString(),productionPromoted:false,remoteBuildTriggered:false,publicFeedChanged:false,uiMode:'normal-cart',merchantSubmissionReady:false,...result};
fs.writeFileSync(path.join(evidenceDir,'draft-deployment.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt,null,2));
