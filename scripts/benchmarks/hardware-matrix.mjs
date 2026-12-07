import fs from 'node:fs';import fsp from 'node:fs/promises';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {spawn,spawnSync,execFileSync} from 'node:child_process';
const root=process.cwd(),source=path.resolve('tmp/build-round2/source'),base=path.resolve('tmp/build-hardware'),suite=process.argv.find(a=>a.startsWith('--suite='))?.slice(8)||'html';
fs.mkdirSync(base,{recursive:true});
assert.ok(['html','generators','astro','memory'].includes(suite),'Unknown benchmark suite');
const monitorFile=path.join(base,suite+'-process-tree.json'),stopFile=path.join(base,suite+'-monitor.stop');
if(fs.existsSync(monitorFile))fs.renameSync(monitorFile,path.join(base,suite+'-process-tree-part-'+Date.now()+'.json'));
assert.ok(!fs.existsSync(stopFile),'Use a fresh monitor output');
const monitor=process.platform==='win32'?spawn('python',[path.join(root,'scripts/benchmarks/windows-process-monitor.py'),String(process.pid),monitorFile,stopFile],{windowsHide:true,stdio:['ignore','pipe','pipe']}):null;
let monitorError='';monitor?.stderr.on('data',chunk=>monitorError+=chunk.toString());
const preload=path.join(root,'scripts/benchmarks/resource-preload.cjs').replaceAll('\\','/');
const common={...process.env,NODE_OPTIONS:'--max-old-space-size=8192 --require="'+preload+'"',UV_THREADPOOL_SIZE:'16',K4_BUILD_JOBS:'4',K4_HTML_WORKERS:'8',ASTRO_BUILD_CONCURRENCY:'8',
 K4_MERCHANT_ARCHITECTURE:'shared',K4_MERCHANT_QUERY_COMPAT:'0',K4_MERCHANT_RECOVERY:'0',K4_BENCH_RAW_HTML:undefined,
 GIT_DIR:path.join(root,'.git'),GIT_WORK_TREE:source,GIT_OPTIONAL_LOCKS:'0',K4_BENCH_TIME:'2026-12-07T17:50:00.000Z',K4_KWLINK_BUILD_SEED:'2026-12-07T17:50:00.000Z',
 K4_BENCH_RECORD:'0',K4_BENCH_NETWORK:path.join(root,'tmp/merchant-controlled/network'),PUBLIC_K4_COMMERCE_API_BASE:'https://k4-commerce-live.wayneheim.workers.dev'};
const hashFiles=directory=>{const hash=crypto.createHash('sha256');function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const file=path.join(dir,entry.name);if(entry.isDirectory())walk(file);else if(entry.name.endsWith('.html'))hash.update(path.relative(directory,file)).update(fs.readFileSync(file));}}walk(directory);return hash.digest('hex');};
const results=[];let expectedDigest;
async function restoreHtml(raw,work) {
 const files=[];function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name),target=path.join(work,path.relative(raw,file));if(entry.isDirectory()){fs.mkdirSync(target,{recursive:true});walk(file);}else if(entry.name.endsWith('.html'))files.push([file,target]);}}walk(raw);let cursor=0;
 await Promise.all(Array.from({length:32},async()=>{while(cursor<files.length){const [from,to]=files[cursor++];await fsp.copyFile(from,to);}}));
}
const counts=suite==='memory'?[4096,8192,24576,49152]:[4,8,12,16,24];
const repetitions=suite==='html'||suite==='generators'?2:1;
for(let repetition=0;repetition<repetitions;repetition++)for(const count of repetition?[...counts].reverse():counts){
 const label=suite+'-'+count+'-'+(repetition+1),dir=path.join(base,label);
 if(fs.existsSync(path.join(dir,'result.json'))){const saved=JSON.parse(fs.readFileSync(path.join(dir,'result.json')));results.push(saved);expectedDigest||=saved.digest;continue;}
 fs.mkdirSync(dir,{recursive:true});
 let args,env={...common,K4_BENCH_PROCESS:path.join(dir,'processes')},cwd=source;
 if(suite==='html') {
  const raw=path.join(source,'tmp/hardware-raw'),work=path.join(base,'html-work');fs.mkdirSync(work,{recursive:true});
  await restoreHtml(raw,work);
  args=[path.join(root,'scripts/benchmarks/hardware-html-workload.mjs'),work,path.join(raw,'merchant-canonical-paths.json'),String(count)];cwd=root;
 }else if(suite==='generators') {
  execFileSync('tar',['-xf',path.resolve('tmp/build-round2/source.tar'),'-C',source]);
  for(const file of JSON.parse(fs.readFileSync('tmp/build-round2/overlay.json'))){const target=path.join(source,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(file,target);}
  args=[path.join(root,'scripts/benchmarks/hardware-generator-workload.mjs'),String(count)];
 }else {
  env.ASTRO_BUILD_CONCURRENCY=String(suite==='memory'?8:count);
  if(suite==='memory')env.NODE_OPTIONS='--max-old-space-size='+count+' --require="'+preload+'"';
  args=['scripts/build-astro-fast.mjs'];
 }
 const started=performance.now(),startedAtMs=Date.now(),child=spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',windowsHide:true,maxBuffer:30*1024*1024});
 const result={suite,count,repetition:repetition+1,status:child.status,seconds:(performance.now()-started)/1000,startedAtMs,endedAtMs:Date.now()};
 fs.writeFileSync(path.join(dir,'stdout.log'),child.stdout||'');fs.writeFileSync(path.join(dir,'stderr.log'),child.stderr||'');
 if(child.status===0&&suite==='html'){result.digest=hashFiles(path.join(base,'html-work'));expectedDigest||=result.digest;assert.equal(result.digest,expectedDigest);}
 if(child.status===0&&(suite==='astro'||suite==='memory')) {
  const validate=spawnSync(process.execPath,['scripts/validate-full-merchant.mjs'],{cwd:source,env:{...env,K4_BENCH_PROCESS:path.join(dir,'validation-processes')},encoding:'utf8',windowsHide:true,maxBuffer:5*1024*1024});result.catalogValidationPassed=validate.status===0;fs.writeFileSync(path.join(dir,'validation.log'),validate.stdout+'\n'+validate.stderr);assert.equal(validate.status,0,'Catalog invalid for '+label);
 }
 fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(result,null,2)+'\n');results.push(result);console.log(JSON.stringify(result));
 // Failed settings are evidence, not reasons to discard the remaining matrix.
}
fs.writeFileSync(path.join(base,suite+'-results.json'),JSON.stringify({results,suite,sourceRevision:fs.readFileSync('tmp/build-round2/source-revision.txt','utf8').trim(),repetitions,productionUnchanged:true},null,2)+'\n');
fs.writeFileSync(stopFile,'done');if(monitor)await new Promise(resolve=>{if(monitor.exitCode!==null)resolve();else monitor.once('close',resolve);});
if(monitorError)console.error('Monitor diagnostic: '+monitorError);
