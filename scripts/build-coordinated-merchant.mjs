import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
const root=process.cwd(),mode=process.argv.includes('--legacy')?'legacy':'shared';
const base=path.join(root,'tmp/merchant-coordinated');
const checkout=path.join(base,mode==='legacy'?'rollback':'release');
assert.ok(fs.existsSync(path.join(checkout,'package.json')),'Prepare the isolated checkout first.');
assert.ok(checkout.startsWith(path.join(root,'tmp')+path.sep));
const log=fs.createWriteStream(path.join(base,mode+'-build.log'));
const env={...process.env,NODE_OPTIONS:'--max-old-space-size=12288',UV_THREADPOOL_SIZE:'16',ASTRO_BUILD_CONCURRENCY:'8',
 GIT_DIR:path.join(root,'.git'),GIT_WORK_TREE:checkout,GIT_OPTIONAL_LOCKS:'0',
 K4_MERCHANT_ARCHITECTURE:mode,K4_MERCHANT_QUERY_COMPAT:mode==='legacy'?'1':'0',K4_MERCHANT_RECOVERY:mode==='legacy'?'1':'0',
 K4_MERCHANT_MIGRATION_CHECK:'1',PUBLIC_K4_COMMERCE_API_BASE:'https://k4-commerce-live.wayneheim.workers.dev',
};
const started=performance.now();
async function run(args) {
 const code=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,args,{cwd:checkout,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  const capture=chunk=>{log.write(chunk);const lines=chunk.toString().split(/\r?\n/).filter(line=>/^\[|^> k4-studios@|\[build\].*(?:Complete|built in)|Error:/.test(line));for(const line of lines)console.log(mode+' '+((performance.now()-started)/1000).toFixed(1)+'s '+line);};
  child.stdout.on('data',capture);child.stderr.on('data',capture);child.on('error',reject);child.on('close',resolve);
 });assert.equal(code,0,'Coordinated build failed; inspect tmp/merchant-coordinated/'+mode+'-build.log');
}
await run(['src/scripts/generateMasterGalleryData.cjs']);
await run(['scripts/prepare-merchant-release.mjs']);
// Preserve A's feed-integrity guard by preparing the coordinated feed first.
await run(['scripts/build-local-fast.mjs']);
await new Promise(resolve=>log.end(resolve));
const report={completedAt:new Date().toISOString(),mode,checkout,seconds:(performance.now()-started)/1000,
 published:false,newRenderingFunctions:0,config:{heapMiB:12288,uvThreads:16,astroConcurrency:8},
 catalog:fs.existsSync(path.join(checkout,'.netlify/merchant-catalog-validation.json'))?JSON.parse(fs.readFileSync(path.join(checkout,'.netlify/merchant-catalog-validation.json'))):null};
fs.writeFileSync(path.join(base,mode+'-build.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
