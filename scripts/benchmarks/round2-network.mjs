import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {execFileSync,spawnSync} from 'node:child_process';
const root=process.cwd(),source=path.resolve('tmp/build-round2/source'),revision=fs.readFileSync('tmp/build-round2/source-revision.txt','utf8').trim(),file='scripts/generate-expedition-snapshots.mjs';
const env={...process.env,SMUGMUG_API_KEY:undefined,NODE_OPTIONS:'--require="'+path.join(root,'scripts/benchmarks/round2-network-preload.cjs').replaceAll('\\','/')+'"',
 K4_BENCH_TIME:'2026-12-07T17:50:00.000Z',K4_BENCH_NETWORK:path.join(root,'tmp/merchant-controlled/network'),K4_BENCH_PROCESS:path.join(root,'tmp/build-round2/network-processes'),K4_BENCH_RECORD:'0'};
const results=[];let snapshot;
for(const optimized of [false,true]) {
 fs.writeFileSync(path.join(source,file),optimized?fs.readFileSync(file):execFileSync('git',['show',revision+':'+file]));
 if(optimized){fs.mkdirSync(path.join(source,'scripts/lib'),{recursive:true});fs.copyFileSync('scripts/lib/map-limited.mjs',path.join(source,'scripts/lib/map-limited.mjs'));}
 const start=performance.now(),out=spawnSync(process.execPath,[file],{cwd:source,env,encoding:'utf8',windowsHide:true});assert.equal(out.status,0,out.stderr);
 const current=JSON.parse(fs.readFileSync(path.join(source,'src/data/Other/Expeditions/gallerySnapshots.generated.json')));
 if(snapshot)assert.deepEqual(current,snapshot);else snapshot=current;
 results.push({optimized,seconds:(performance.now()-start)/1000,stdout:out.stdout});console.log(JSON.stringify(results.at(-1)));
}
fs.writeFileSync('tmp/build-round2/network-results.json',JSON.stringify({results,snapshotsIdentical:true,limitation:'Frozen responses with a synthetic 150ms delay per request. Demonstrates bounded overlap; not a measurement of current live SmugMug latency. No production refresh policy or runtime fetches changed.'},null,2)+'\n');
