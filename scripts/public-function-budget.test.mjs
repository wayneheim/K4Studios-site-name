import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {explicitFunctionPaths} from './limit-ssr-routes.mjs';
import functionBudget from '../netlify/lib/function-budget.cjs';

const built=await build({entryPoints:['src/data/seriesDefinitions.js'],bundle:true,write:false,format:'esm',platform:'node'});
const {fetchPricingConfig}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
test('public pricing loads all pricing and copy from one static read',async()=>{
  const previous=globalThis.fetch,calls=[];
  const data={pricing:{sketch:{},foundation:{},chronicle:{},legend:{}},descriptions:{label:'same'},cardCopy:{title:'same'},infoCopy:{title:'same'}};
  try{globalThis.fetch=async(url,options)=>{calls.push({url,options});return Response.json(data);};
    assert.deepEqual(await fetchPricingConfig(),data);
    assert.deepEqual(calls,[{url:'/pricingConfig.json',options:undefined}]);
  }finally{globalThis.fetch=previous;}
});
test('failed static pricing never falls through to a function',async()=>{
  const previous=globalThis.fetch,calls=[];
  try{globalThis.fetch=async url=>{calls.push(url);return new Response('',{status:503});};
    assert.equal((await fetchPricingConfig()).pricing,null);
    assert.deepEqual(calls,['/pricingConfig.json']);
  }finally{globalThis.fetch=previous;}
});

test('admin pricing retains its live uncached read under the standing admin exception',async()=>{
  const previousFetch=globalThis.fetch,previousWindow=globalThis.window,calls=[];
  try{
    globalThis.window={location:{pathname:'/admin/GalleryEditor'}};
    globalThis.fetch=async(url,options)=>{calls.push({url,options});return Response.json({pricing:{live:{price:42}},infoCopy:{title:'current'}});};
    assert.deepEqual((await fetchPricingConfig()).pricing,{live:{price:42}});
    assert.deepEqual(calls,[{url:'/.netlify/functions/pricingConfig',options:{cache:'no-store'}}]);
  }finally{globalThis.fetch=previousFetch;if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;}
});
test('serverless admission excludes static routes and unused framework endpoints',()=>{
  const paths=explicitFunctionPaths([
    {routeData:{route:'/data/engraineddata.json',component:'src/pages/data/engrainedData.json.ts',prerender:true}},
    {routeData:{route:'/_image',component:'node_modules/astro/dist/assets/endpoint/generic.js',prerender:false}},
    {routeData:{route:'/api/cart/quote',component:'src/pages/api/cart/quote.ts',prerender:false}},
    {routeData:{route:'/admin/print/certificate/[certificateid]',component:'src/pages/admin/print/certificate/[certificateId].astro',prerender:false}},
  ]);
  assert.ok(!paths.includes('/*'));assert.ok(!paths.includes('/_image'));
  assert.ok(paths.includes('/api/cart/quote'));
  assert.ok(paths.includes('/admin/print/certificate/:certificateId'));
  assert.throws(()=>explicitFunctionPaths([{route:'/[...path]',component:'src/pages/[...path].astro',prerender:false}]),/catch-all/);
});

test('budget instrumentation preserves handler inputs and results without logging customer data',async()=>{
  const previous=console.log,records=[],event={httpMethod:'POST',body:'private-customer-data',headers:{Authorization:'private-key'}},context={test:true},result={statusCode:202,body:'same'};
  try{
    console.log=line=>records.push(JSON.parse(line));
    const handler=functionBudget.withFunctionBudget('order-email',(actualEvent,actualContext)=>{assert.equal(actualEvent,event);assert.equal(actualContext,context);return result;});
    assert.equal(await handler(event,context),result);
    assert.deepEqual(records,[{event:'k4_function_budget',function:'order-email',method:'POST',ledger:'transaction',kind:'order-notification'}]);
  }finally{console.log=previous;}
});

test('EditorPro reads enter the admin lane; mixed public inventory reads remain unclassified',async()=>{
 const previous=console.log,records=[];
 try{console.log=line=>records.push(JSON.parse(line));const handler=functionBudget.withFunctionBudget('pricingConfig',()=>({statusCode:200}));await handler({httpMethod:'GET',headers:{referer:'https://editorpro-dev.k4studios.com/admin/GalleryEditor'}},{});assert.equal(records[0].kind,'administrative-read');assert.equal(records[0].ledger,'transaction');assert.equal(functionBudget.classification('seriesRegistry','GET','public').ledger,'unclassified');}
 finally{console.log=previous;}
});
