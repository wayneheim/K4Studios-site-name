import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {parse} from 'parse5';
function examine(files){let nodes=0,bytes=0;for(const file of files){const html=fs.readFileSync(file,'utf8');bytes+=Buffer.byteLength(html);const visit=node=>{nodes++;for(const child of node.childNodes||[])visit(child);};visit(parse(html,{sourceCodeLocationInfo:true}));}return {nodes,bytes,files:files.length};}
if(!isMainThread){parentPort.postMessage(examine(workerData));}
else {
 const files=[],directory=path.resolve('tmp/build-round2/shared-baseline-1/dist');
 function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,e.name);if(e.isDirectory())walk(file);else if(e.name.endsWith('.html'))files.push(file);}}walk(directory);
 const results=[];for(const count of [1,4,8]) {
  const start=performance.now(),batches=Array.from({length:count},()=>[]);files.forEach((file,index)=>batches[index%count].push(file));
  const output=count===1?[examine(files)]:await Promise.all(batches.map(batch=>new Promise((resolve,reject)=>{const worker=new Worker(new URL(import.meta.url),{workerData:batch,execArgv:[]});worker.once('message',resolve);worker.once('error',reject);worker.once('exit',code=>{if(code)reject(Error('Worker failed '+code));});})));
  const result={workers:count,seconds:(performance.now()-start)/1000,files:output.reduce((n,row)=>n+row.files,0),nodes:output.reduce((n,row)=>n+row.nodes,0),bytes:output.reduce((n,row)=>n+row.bytes,0)};
  if(results.length)for(const key of ['files','nodes','bytes'])assert.equal(result[key],results[0][key]);results.push(result);console.log(JSON.stringify(result));
 }
 fs.writeFileSync('tmp/build-round2/worker-results.json',JSON.stringify({results,scope:'Actual generated HTML parse/traversal only; worker startup included. This is not multithreaded Astro rendering or a whole-build speedup.'},null,2)+'\n');
}
