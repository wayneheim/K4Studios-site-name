import fs from 'node:fs/promises';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {normalizeMerchantHTML} from './normalize-merchant-html.mjs';
import {detectBuildResources} from './build-resources.mjs';
async function transform(files,routing) {
 let parsed=0,rewritten=0,links=0,cursor=0,failure;
 await Promise.all(Array.from({length:8},async()=>{while(!failure&&cursor<files.length){
  const file=files[cursor++];try {
   const original=await fs.readFile(file,'utf8'),result=normalizeMerchantHTML(original,routing);parsed+=result.parsed;
   if(result.html!==original){await fs.writeFile(file,result.html);rewritten++;links+=result.links;}
  }catch(error){failure||=error;}
 }}));if(failure)throw failure;return {parsed,rewritten,links};
}
export async function normalizeMerchantFiles(files,routing,{workers=detectBuildResources().htmlWorkers}={}) {
 if(!Number.isInteger(workers)||workers<1||workers>32)throw Error('HTML workers must be 1–32');
 if(workers===1||files.length<64)return {...await transform(files,routing),workers:1};
 const batches=Array.from({length:workers},()=>[]);files.forEach((file,index)=>batches[index%workers].push(file));
 const active=[];
 try {
  const settled=await Promise.allSettled(batches.map(batch=>new Promise((resolve,reject)=>{
   // These are local Node build threads, not deployed Cloudflare Workers.
   // No network or timestamps are used, so benchmark preloads are unnecessary.
   const worker=new Worker(new URL(import.meta.url),{workerData:{files:batch,routing},execArgv:[],env:{...process.env,NODE_OPTIONS:''}});active.push(worker);
   worker.once('message',resolve);worker.once('error',reject);worker.once('exit',code=>{if(code)reject(Error('Merchant HTML worker failed: '+code));});
  })));
  const failure=settled.find(result=>result.status==='rejected');if(failure)throw failure.reason;
  const results=settled.map(result=>result.value);
  return {...results.reduce((sum,row)=>({parsed:sum.parsed+row.parsed,rewritten:sum.rewritten+row.rewritten,links:sum.links+row.links}),{parsed:0,rewritten:0,links:0}),workers};
 } finally {await Promise.allSettled(active.map(worker=>worker.terminate()));}
}
if(!isMainThread)parentPort.postMessage(await transform(workerData.files,workerData.routing));
