// Actual Worker response through localhost Chromium's HTTP cache. No public
// images, provider requests, persistent browser component or deployment.
import fs from 'node:fs/promises';import http from 'node:http';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {chromium} from 'playwright';
import worker from '../../../cloudflare-worker/k4-image-proxy.js';
const bytes=await fs.readFile('tmp/cloud-connector-proof/s.webp'),checksum='a'.repeat(32),sha=crypto.createHash('sha256').update(bytes).digest('hex'),id='i-browsertest';
const asset={key:`webp/${id}/${checksum}/webp-s60-m50-l75-v2/l/test.webp`,sha256:sha};
const pointer={imageId:id,galleries:['Galleries/Test'],source:{checksum,serial:1},active:{checksum,serial:1,profile:'webp-s60-m50-l75-v2',assets:{l:asset}}};
let enabled=false,requests=0,registries=0,statuses=[];
const previous=globalThis.caches;
globalThis.caches={default:{async match(request){if(!request.url.startsWith('https://k4-r2-cache.invalid/'))return null;return new Response(bytes,{headers:{ETag:'"'+sha+'"','Content-Type':'image/webp','Content-Length':String(bytes.length),Age:'130259',Date:new Date(Date.now()-130259000).toUTCString(),'Cache-Control':'public, max-age=31536000, immutable'}});},async put(){}}};
const server=http.createServer(async(req,res)=>{
 try{
  if(!req.url.startsWith('/img/')){res.setHeader('Content-Type','text/html');res.setHeader('Cache-Control','no-store');res.end('<!doctype html><img src="/img/'+id+'/l.webp">');return;}
  requests++;
  const r=await worker.fetch(new Request('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:req.headers}),{IMAGE_R2_ENABLED:'true',IMAGE_BROWSER_CACHE_24H:String(enabled),ANALYTICS_ENABLED:'false',IMAGE_REGISTRY:{async get(){registries++;return {json:async()=>pointer};}}},{waitUntil(){}});
  statuses.push(r.status);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch(error){res.statusCode=500;res.end(error.message);}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']}),results=[];
try{
 for(const mode of [false,true]){
  enabled=mode;requests=0;registries=0;statuses=[];
  const context=await browser.newContext({serviceWorkers:'block'});await context.addCookies([{name:'k4_vid',value:'fixture',url:origin}]);const page=await context.newPage();
  for(let visit=0;visit<3;visit++){await page.goto(origin+'/visit-'+visit);await page.locator('img').evaluate(image=>image.decode());assert.equal(await page.locator('img').evaluate(image=>image.naturalWidth),400);}
  results.push({cache24h:mode,pageVisits:3,imageNetworkRequests:requests,workerCalls:requests,registryReads:registries,statuses:[...statuses]});await context.close();
 }
 assert.equal(results[0].workerCalls,3);assert.equal(results[1].workerCalls,1);
 const report={testedAt:new Date().toISOString(),scope:'Actual local Worker + Chromium HTTP cache; retained-image exception only',passed:true,results,publicImageRequests:0,providerWorkerRequests:0,serviceWorkerAdded:false};
 await fs.writeFile('docs/image-retained-browser-cache-validation-2026-12-10.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));globalThis.caches=previous;}
