import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
const root=process.cwd(),directory=path.join(root,'tmp/merchant-controlled'),source=path.join(directory,'source');
const files=JSON.parse(fs.readFileSync('tmp/merchant-change-sets/manifest.json')).categories.A.files;
const preload=path.join(root,'scripts/benchmarks/controlled-preload.cjs').replaceAll('\\','/');
const fixedTime='2026-12-07T17:50:00.000Z';
fs.mkdirSync(path.join(directory,'network'),{recursive:true});
const feedHash=crypto.createHash('sha256').update(fs.readFileSync('public/google-merchant-feed.xml')).digest('hex');
const safe=file=>{assert.ok(path.resolve(file).startsWith(source+path.sep));return file;};
function reset(optimized) {
  execFileSync('tar',['-xf',path.join(directory,'source.tar'),'-C',source]);
  for(const file of files) {
    const baseline=path.join(root,'tmp/merchant-change-sets/A/before',file);
    const target=safe(path.join(source,file));
    if(!fs.existsSync(baseline)&&fs.existsSync(target))fs.unlinkSync(target);
    if(optimized) {fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,'tmp/merchant-change-sets/A/after',file),target);}
  }
  fs.mkdirSync(path.join(source,'.netlify'),{recursive:true});
  fs.copyFileSync(path.join(root,'.netlify/state.json'),path.join(source,'.netlify/state.json'));
}
async function run(label,{optimized=false,record=false,uv='32',concurrency='16',heap='24576',command=null}={}) {
  reset(optimized);
  const runDir=path.join(directory,label);fs.mkdirSync(runDir,{recursive:true});
  const canonical=JSON.parse(fs.readFileSync(path.join(source,'package.json'))).scripts.build;
  const pipeline=command||(optimized?canonical.replace('npm run sanitize:public-output','node scripts/sanitize-public-output-fast.mjs --concurrency=16'):canonical);
  const stream=fs.createWriteStream(path.join(runDir,'build.log'));let pending='';const events=[];
  const started=performance.now();
  const capture=chunk=>{stream.write(chunk);pending+=chunk.toString();let end;while((end=pending.indexOf('\n'))>=0){
    const line=pending.slice(0,end).replace(/\r$/,'');pending=pending.slice(end+1);
    if(/^> k4-studios@|\[build\].*(?:built in|Complete)|Rewrote|"sanitizer"|audit passed|REFUSING|Error:|ERROR/.test(line)) {
      const event={seconds:(performance.now()-started)/1000,line};events.push(event);console.log(label+' '+event.seconds.toFixed(1)+'s '+line);
    }
  }};
  const code=await new Promise((resolve,reject)=>{
    const child=spawn(pipeline,{cwd:source,shell:true,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,
      NODE_OPTIONS:`--max-old-space-size=${heap} --require="${preload}"`,UV_THREADPOOL_SIZE:uv,ASTRO_BUILD_CONCURRENCY:concurrency,
      GIT_DIR:path.join(root,'.git'),GIT_WORK_TREE:source,GIT_OPTIONAL_LOCKS:'0',
      K4_KWLINK_BUILD_SEED:fixedTime,K4_BENCH_TIME:fixedTime,K4_BENCH_RECORD:record?'1':'0',
      K4_BENCH_NETWORK:path.join(directory,'network'),K4_BENCH_PROCESS:path.join(runDir,'processes'),
      PUBLIC_K4_COMMERCE_API_BASE:'https://k4-commerce-live.wayneheim.workers.dev',
    }});child.stdout.on('data',capture);child.stderr.on('data',capture);child.on('error',reject);child.on('close',resolve);
  });
  await new Promise(resolve=>stream.end(resolve));
  const result={label,optimized,record,uv,concurrency,heap,code,seconds:(performance.now()-started)/1000,events};
  fs.writeFileSync(path.join(runDir,'result.json'),JSON.stringify(result,null,2));
  assert.equal(code,0,'Controlled build failed; inspect '+path.join(runDir,'build.log'));
  if(!command) {
    fs.renameSync(safe(path.join(source,'dist')),path.join(runDir,'dist'));
    fs.renameSync(safe(path.join(source,'.netlify')),path.join(runDir,'netlify'));
  }
  console.log('COMPLETE '+label+' '+result.seconds.toFixed(1)+'s');return result;
}
const results=[];
const resume=process.argv.includes('--resume-baseline-2');
const hardware=process.argv.includes('--hardware-only');
if(hardware) {
  results.push(...JSON.parse(fs.readFileSync(path.join(root,'docs/build-controlled-benchmark-2026-12-07.json'))).results);
  results.push(await run('optimized-hardware-8',{optimized:true,uv:'16',concurrency:'8',heap:'12288'}));
} else if(resume) {
  for(const label of ['capture','baseline-1','optimized-1','optimized-2'])results.push(JSON.parse(fs.readFileSync(path.join(directory,label,'result.json'))));
  results.push(await run('baseline-2-retry',{optimized:false}));
} else {
results.push(await run('capture',{record:true,command:'node scripts/generate-expedition-snapshots.mjs'}));
// Same machine, dependency tree, frozen API responses, source revision, seed,
// timestamp policy, heap, UV threads and Astro concurrency. ABBA limits order bias.
for(const [label,optimized] of [['baseline-1',false],['optimized-1',true],['optimized-2',true],['baseline-2',false]])
  results.push(await run(label,{optimized}));
}
assert.equal(crypto.createHash('sha256').update(fs.readFileSync('public/google-merchant-feed.xml')).digest('hex'),feedHash);
fs.writeFileSync(path.join(root,'docs/build-controlled-benchmark-2026-12-07.json'),JSON.stringify({
  completedAt:new Date().toISOString(),fixedTime,sourceRevision:JSON.parse(fs.readFileSync('tmp/merchant-change-sets/manifest.json')).base,
  ordering:'ABBA; four complete builds; network capture not timed as a build',results,productionFeedUnchanged:true,
  failedAttempts:fs.existsSync(path.join(directory,'baseline-2/result.json'))?[JSON.parse(fs.readFileSync(path.join(directory,'baseline-2/result.json')))]:[],
  limitations:'OS filesystem cache is not flushed; this is a warm/developer build benchmark. No BIOS, power-plan, antivirus or permanent affinity changes. Remote refresh is replayed only in this ignored benchmark snapshot; normal production freshness is unchanged.',
},null,2)+'\n');
