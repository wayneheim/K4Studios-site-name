import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import {build} from 'esbuild';import {chromium} from 'playwright';import {fileURLToPath} from 'node:url';

test('real browser transport uses one simple cross-origin POST per action, with no preflight or rapid-action loss',async()=>{
 const requests=[];
 const server=http.createServer(async(req,res)=>{
  if(req.url==='/__k4e'){
   let body='';for await(const chunk of req)body+=chunk;
   requests.push({method:req.method,headers:req.headers,body:body?JSON.parse(body):null});
   res.writeHead(204,{'Access-Control-Allow-Origin':req.headers.origin||'*','Access-Control-Allow-Credentials':'true'});res.end();
  }else{res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><body>Local analytics fixture</body>');}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;
 const browser=await chromium.launch(),page=await browser.newPage();
 try{
  const bundled=await build({entryPoints:[fileURLToPath(new URL('../src/utils/analytics.ts',import.meta.url))],absWorkingDir:fileURLToPath(new URL('..',import.meta.url)),tsconfigRaw:{},bundle:true,write:false,format:'iife',platform:'browser'});
  const code=bundled.outputFiles[0].text.replaceAll('https://edge.k4studios.com','http://localhost:'+port);
  await page.addInitScript(()=>Object.defineProperty(navigator,'webdriver',{get:()=>false}));
  await page.addInitScript(()=>Object.defineProperty(document,'referrer',{get:()=> 'https://www.k4studios.com/Galleries/Previous/all?q=private-title&view=grid'}));
  await page.goto(`http://127.0.0.1:${port}/Galleries/Test/all`);await page.addScriptTag({content:code});
  await page.evaluate(()=>{
   const selection={theme:null,horizontal:true,vertical:true,favorites:false,oim:true,series:'sketch',searchActive:true,query:'never record this'};
   for(const oim of [true,false])window.k4track('collection_control',{galleryId:'/Galleries/Test',pageType:'gallery',trigger:'oim',sourceLayer:'collection_control_oim_v1',collectionControl:{version:1,action:'oim',eventId:crypto.randomUUID(),selection:{...selection,oim},resultCount:oim?2:5}});
   window.k4track('page_view');
  });
  for(let attempt=0;attempt<100&&requests.length<3;attempt++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(requests.length,3);assert.ok(requests.every(req=>req.method==='POST'));
  assert.ok(requests.every(req=>req.headers['content-type'].startsWith('text/plain')));
  assert.equal(requests.filter(req=>req.body.event==='page_view').length,1);
  const controls=requests.filter(req=>req.body.event==='collection_control');
  assert.deepEqual(controls.map(req=>req.body.collection_control.selection.oim),[true,false]);
  assert.deepEqual(controls.map(req=>req.body.collection_control.resultCount),[2,5]);
  assert.deepEqual(controls.map(req=>req.body.event_order),[1,2]);
  assert.equal(new Set(controls.map(req=>req.body.collection_control.eventId)).size,2);
  assert.ok(controls.every(req=>req.body.event_ts_ms===req.body.collection_control.eventTsMs));
  assert.ok(!JSON.stringify(controls).includes('never record this'));
  assert.ok(!JSON.stringify(controls).includes('private-title'));
  assert.ok(controls.every(req=>req.body.document_referrer==='https://www.k4studios.com/Galleries/Previous/all'));
 }finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
