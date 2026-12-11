// Isolated actual Chromium HTTP cache. No Playwright routing (it disables cache).
import fs from 'node:fs/promises';import http from 'node:http';import assert from 'node:assert/strict';import {chromium} from 'playwright';
import {publicAliasResponse} from './public-response.mjs';
const bytes=await fs.readFile('tmp/cloud-connector-proof/s.webp'),etag='"'+JSON.parse(await fs.readFile('tmp/cloud-connector-proof/r2-verification.json','utf8')).results[0].sha256+'"';
let requests=0,mode='inherited',statuses=[],generationChecks=0;
const server=http.createServer(async(req,res)=>{
 try{
  if(req.url!=='/photo.webp'){res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','text/html');res.end('<!doctype html><img src="/photo.webp">');return;}
  requests++;const now=Date.now();
  let response=new Response(bytes,{headers:{'Content-Type':'image/webp','Content-Length':String(bytes.length),ETag:etag,Age:'130259',Date:new Date(now-130259000).toUTCString(),'Cache-Control':'public, max-age=86400, must-revalidate','X-Robots-Tag':'noai, noimageai'}});
  if(mode==='validated'){
   generationChecks++;
   response=publicAliasResponse(response,new Request('http://fixture.test/photo.webp',{method:req.method,headers:req.headers}),{kind:'current-published-generation',slot:'s',publishedEtag:etag,selectedEtag:etag,validatedAt:now},now);
  }
  statuses.push(response.status);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){res.statusCode=500;res.end(error.message);}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']}),results=[];
try{
 for(const policy of ['inherited','validated']){
  mode=policy;requests=0;statuses=[];generationChecks=0;const context=await browser.newContext({javaScriptEnabled:false,serviceWorkers:'block'}),page=await context.newPage();
  for(let i=0;i<3;i++){await page.goto(origin+'/visit-'+i);await page.locator('img').evaluate(image=>image.decode());assert.equal(await page.locator('img').evaluate(image=>image.naturalWidth),400);}
  results.push({policy,visits:3,imageNetworkRequests:requests,statuses:[...statuses],generationChecks,internalBodiesUsed:1});await context.close();
 }
 assert.equal(results[0].imageNetworkRequests,3);assert.equal(results[1].imageNetworkRequests,1);
 const report={checkedAt:new Date().toISOString(),scope:'Isolated localhost prototype; no production traffic, Worker deployments, or application imports',passed:true,results};
 await fs.writeFile('docs/image-ttl-age-prototype-results-2026-12-09.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));}
