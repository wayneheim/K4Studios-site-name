import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {spawn,spawnSync} from 'node:child_process';
const root=process.cwd(),checkout=path.resolve('tmp/astro7-parallel'),directory=path.resolve('tmp/astro7-results');fs.mkdirSync(directory,{recursive:true});
const specified=process.argv.find(value=>value.startsWith('--workers='))?.slice(10),counts=specified?specified.split(',').map(Number):[0,4,8,16,24];
const nodeExecutable=process.argv.find(value=>value.startsWith('--node='))?.slice(7)||process.execPath;
const pageConcurrency=Number(process.argv.find(value=>value.startsWith('--concurrency='))?.slice(14)||1);
const heapMiB=Number(process.argv.find(value=>value.startsWith('--heap='))?.slice(7)||8192);
const customLabel=process.argv.find(value=>value.startsWith('--label='))?.slice(8);
assert.ok(counts.every(value=>Number.isInteger(value)&&value>=0&&value<=32),'Workers must be integers from 0 to 32');
assert.ok(Number.isInteger(pageConcurrency)&&pageConcurrency>=1&&pageConcurrency<=64,'Concurrency must be 1 to 64');
assert.ok(Number.isInteger(heapMiB)&&heapMiB>=1024,'Heap must be at least 1024 MiB');
if(customLabel){assert.match(customLabel,/^[a-z0-9-]+$/);assert.equal(counts.length,1,'Custom labels require one worker count');}
const preload=path.join(root,'scripts/benchmarks/resource-preload.cjs').replaceAll('\\','/');
const rows=[];
for(const workers of counts) {
 const label=customLabel||(workers?'workers-'+workers:'serial'),dir=path.join(directory,label);
 assert.ok(!fs.existsSync(path.join(dir,'result.json')),'Existing evidence: choose a fresh --label before running again');
 fs.mkdirSync(dir,{recursive:true});
 const monitorFile=path.join(dir,'process-tree.json'),stopFile=path.join(dir,'monitor.stop');
 if(fs.existsSync(stopFile))fs.unlinkSync(stopFile);
 const monitor=spawn('python',[path.join(root,'scripts/benchmarks/windows-process-monitor.py'),String(process.pid),monitorFile,stopFile],{windowsHide:true,stdio:'ignore'});
 const env={...process.env,PATH:path.dirname(nodeExecutable)+path.delimiter+process.env.PATH,NODE_OPTIONS:'--max-old-space-size='+heapMiB+' --require="'+preload+'"',UV_THREADPOOL_SIZE:'16',K4_BUILD_JOBS:'4',K4_HTML_WORKERS:'4',ASTRO_BUILD_CONCURRENCY:String(pageConcurrency),K4_ASTRO_RENDER_WORKERS:String(workers),
  K4_MERCHANT_ARCHITECTURE:'shared',K4_MERCHANT_QUERY_COMPAT:'0',K4_MERCHANT_RECOVERY:'0',K4_BENCH_RAW_HTML:undefined,
  K4_BUILD_PROFILE_CACHE:'1',
  K4_BENCH_TIME:'2026-12-07T17:50:00.000Z',K4_KWLINK_BUILD_SEED:'2026-12-07T17:50:00.000Z',K4_BENCH_RECORD:'0',K4_BENCH_NETWORK:path.join(root,'tmp/merchant-controlled/network'),K4_BENCH_PROCESS:path.join(dir,'processes'),
  PUBLIC_K4_COMMERCE_API_BASE:'https://k4-commerce-live.wayneheim.workers.dev',GIT_OPTIONAL_LOCKS:'0'};
 const log=fs.createWriteStream(path.join(dir,'build.log')),started=performance.now(),startedAtMs=Date.now(),events=[];let pending='';
 const capture=chunk=>{log.write(chunk);pending+=chunk.toString();let end;while((end=pending.indexOf('\n'))>=0){const line=pending.slice(0,end).replace(/\r$/,'');pending=pending.slice(end+1);if(/\[pipeline\]|\[build\].*(?:Complete|Building|built in)|parallel|worker|Error:|ERROR|error|serialization/i.test(line)){events.push({seconds:(performance.now()-started)/1000,line});console.log(label+' '+((performance.now()-started)/1000).toFixed(1)+'s '+line);}}};
 // The first full run refreshes all generators. Subsequent complete runs use
 // that same pipeline too, so comparisons include identical validation work.
 const status=await new Promise((resolve,reject)=>{const child=spawn(nodeExecutable,['scripts/build-pipeline.mjs'],{cwd:checkout,env,windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',capture);child.stderr.on('data',capture);child.once('error',reject);child.once('close',resolve);});
 await new Promise(resolve=>log.end(resolve));
 const result={workers,perWorkerConcurrency:pageConcurrency,heapMiB,nodeExecutable,status,seconds:(performance.now()-started)/1000,startedAtMs,endedAtMs:Date.now(),events};fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(result,null,2)+'\n');rows.push(result);
 fs.writeFileSync(stopFile,'done');await new Promise(resolve=>{if(monitor.exitCode!==null)resolve();else monitor.once('close',resolve);});
 if(status!==0){console.log('FAILED '+label+'; inspect compatibility error before continuing.');break;}
 fs.renameSync(path.join(checkout,'dist'),path.join(dir,'dist'));fs.renameSync(path.join(checkout,'.netlify'),path.join(dir,'netlify'));
 console.log('COMPLETE '+label+' '+result.seconds.toFixed(2)+'s');
}
fs.writeFileSync(path.join(directory,'matrix.json'),JSON.stringify({rows,astro:'7.4.0',netlify:'8.2.14',reactIntegration:'7.1.9',productionUpgraded:false,productionDeployed:false},null,2)+'\n');
