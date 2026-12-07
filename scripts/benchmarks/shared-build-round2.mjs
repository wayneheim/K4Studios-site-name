import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
const root=process.cwd(),directory=path.join(root,'tmp/build-round2'),source=path.join(directory,'source');
const arg=name=>process.argv.find(value=>value.startsWith('--'+name+'='))?.slice(name.length+3);
const label=arg('label')||'shared-baseline-1';
assert.match(label,/^[a-z0-9-]+$/);
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const feedHash=hash(fs.readFileSync('public/google-merchant-feed.xml'));
fs.mkdirSync(directory,{recursive:true});
const archive=path.join(directory,'source.tar');
if(!fs.existsSync(archive)) {
 execFileSync('git',['archive','--format=tar','-o',archive,'HEAD']);
 fs.writeFileSync(path.join(directory,'source-revision.txt'),execFileSync('git',['rev-parse','HEAD']));
}
fs.mkdirSync(source,{recursive:true});
for(const folder of ['dist','.netlify']) {
 const target=path.resolve(source,folder);assert.ok(target.startsWith(source+path.sep));
 fs.rmSync(target,{recursive:true,force:true});
}
execFileSync('tar',['-xf',archive,'-C',source]);
let links=0;
function dependencies(from,to) {
 fs.mkdirSync(to,{recursive:true});
 for(const entry of fs.readdirSync(from,{withFileTypes:true})) {
  const a=path.join(from,entry.name),b=path.join(to,entry.name);
  if(entry.isDirectory())dependencies(a,b);
  else if(!fs.existsSync(b)) {
   const resolved=entry.isSymbolicLink()?fs.realpathSync(a):a;
   if(fs.statSync(resolved).isDirectory())dependencies(resolved,b);else {fs.linkSync(resolved,b);links++;}
  }
 }
}
if(!fs.existsSync(path.join(source,'node_modules/.package-lock.json')))dependencies(path.join(root,'node_modules'),path.join(source,'node_modules'));
fs.copyFileSync('.env.local',path.join(source,'.env.local'));
fs.mkdirSync(path.join(source,'.netlify'),{recursive:true});fs.copyFileSync('.netlify/state.json',path.join(source,'.netlify/state.json'));
const overlay=arg('overlay');
if(overlay)for(const file of JSON.parse(fs.readFileSync(overlay,'utf8'))) {
 const target=path.resolve(source,file);assert.ok(target.startsWith(source+path.sep));
 fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(file,target);
}
const canonical=JSON.parse(fs.readFileSync(path.join(source,'package.json'))).scripts.build;
const command=arg('command')||'npm run build';
const runDir=path.join(directory,label);assert.ok(!fs.existsSync(path.join(runDir,'result.json')),'Use a new run label');fs.mkdirSync(runDir,{recursive:true});
const stream=fs.createWriteStream(path.join(runDir,'build.log'));const started=performance.now(),events=[];let pending='';
function capture(chunk) {
 stream.write(chunk);pending+=chunk.toString();let end;
 while((end=pending.indexOf('\n'))>=0) {
  const line=pending.slice(0,end).replace(/\r$/,'').replace(/\x1b\[[0-9;]*m/g,'');pending=pending.slice(end+1);
  if(/^> k4-studios@|\[build\].*(?:Building|built in|Complete)|\[merchant-links\]|Rewrote|"sanitizer"|audit passed|REFUSING|Error:|ERROR|\[pipeline\]/.test(line)) {
   const event={seconds:(performance.now()-started)/1000,line};events.push(event);console.log(label+' '+event.seconds.toFixed(1)+'s '+line);
  }
 }
}
const preload=path.join(root,arg('profile')?'scripts/benchmarks/resource-preload.cjs':'scripts/benchmarks/controlled-preload.cjs').replaceAll('\\','/');
const code=await new Promise((resolve,reject)=>{
 const child=spawn(command,{cwd:source,shell:true,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,
  NODE_OPTIONS:(arg('adaptive')?'':'--max-old-space-size='+(arg('heap')||'24576')+' ')+'--require="'+preload+'"',UV_THREADPOOL_SIZE:arg('adaptive')?undefined:'32',ASTRO_BUILD_CONCURRENCY:arg('adaptive')?undefined:arg('concurrency')||'16',
  K4_BUILD_JOBS:arg('jobs')||(arg('adaptive')?undefined:'4'),K4_HTML_WORKERS:arg('html-workers')||(arg('adaptive')?undefined:'4'),
  K4_BENCH_RAW_HTML:arg('capture-raw')?path.join(source,'tmp/hardware-raw'):undefined,
  GIT_DIR:path.join(root,'.git'),GIT_WORK_TREE:source,GIT_OPTIONAL_LOCKS:'0',
  K4_KWLINK_BUILD_SEED:'2026-12-07T17:50:00.000Z',K4_BENCH_TIME:'2026-12-07T17:50:00.000Z',K4_BENCH_RECORD:'0',
  K4_BENCH_NETWORK:path.join(root,'tmp/merchant-controlled/network'),K4_BENCH_PROCESS:path.join(runDir,'processes'),
  K4_MERCHANT_ARCHITECTURE:arg('architecture')||'shared',K4_MERCHANT_QUERY_COMPAT:'0',K4_MERCHANT_RECOVERY:arg('architecture')==='legacy'?'1':'0',
  PUBLIC_K4_COMMERCE_API_BASE:'https://k4-commerce-live.wayneheim.workers.dev',
 }});child.stdout.on('data',capture);child.stderr.on('data',capture);child.on('error',reject);child.on('close',resolve);
});
await new Promise(resolve=>stream.end(resolve));
const result={label,code,seconds:(performance.now()-started)/1000,sourceRevision:fs.readFileSync(path.join(directory,'source-revision.txt'),'utf8').trim(),
 command,canonicalPipelineHash:hash(canonical),overlay:overlay?JSON.parse(fs.readFileSync(overlay)):[],architecture:arg('architecture')||'shared',astroConcurrency:arg('concurrency')||'16',jobs:arg('jobs')||'4',htmlWorkers:arg('html-workers')||'4',events};
assert.equal(hash(fs.readFileSync('public/google-merchant-feed.xml')),feedHash,'Working feed changed');
fs.writeFileSync(path.join(runDir,'result.json'),JSON.stringify(result,null,2)+'\n');
assert.equal(code,0,'Build failed; inspect '+runDir+'/build.log');
fs.renameSync(path.join(source,'dist'),path.join(runDir,'dist'));
fs.renameSync(path.join(source,'.netlify'),path.join(runDir,'netlify'));
console.log(JSON.stringify({label,code,seconds:result.seconds,newDependencyLinks:links}));
