import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {NetlifyAPI} from '@netlify/api';
import {getToken} from '../node_modules/netlify-cli/dist/utils/command-helpers.js';
import dotenv from 'dotenv';
const root=process.cwd(),repair=JSON.parse(fs.readFileSync('docs/expedition-runtime-repair-prepared-2026-11-30.json'));
const [token]=await getToken(),api=new NetlifyAPI(token),site=await api.getSite({siteId:'0849dde2-1b6e-4016-b0f4-1d609f1b8283'});
const entry=await api.getEnvVar({accountId:site.account_slug,siteId:site.id,key:'SMUGMUG_API_KEY'});
const configured=entry.values.find(v=>v.context==='production');assert.ok(configured?.value,'Production key setting must exist');
const key=dotenv.parse(fs.readFileSync('.env.local')).SMUGMUG_API_KEY;assert.ok(key);
const originalFetch=globalThis.fetch,originalKey=process.env.SMUGMUG_API_KEY,originalError=console.error;
const evidence={checkedAt:new Date().toISOString(),productionDeployId:site.published_deploy.id,productionEnvironmentKeyPresent:true,verificationCredential:'existing local SmugMug key; no credential exported to Netlify',productionCredentialEqualityVerified:false,productionDeployed:false,hostedFunctionInvocations:0,apiCalls:0,rows:[]};
try{
 process.env.SMUGMUG_API_KEY=key;
 globalThis.fetch=async(input,options)=>{
  const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url);
  if(url.origin!=='https://api.smugmug.com')throw Error('External request outside gallery API blocked');
  evidence.apiCalls++;
  try{return await originalFetch(input,{...options,signal:AbortSignal.timeout(30000)});}catch{throw Error('Gallery API request failed');}
 };
 console.error=()=>{}; // Existing Astro error logging must not echo API URLs.
 for(const checkout of [repair.repairDirectory,path.join(root,'tmp/image-netlify-preview')]){
  const handler=(await import(pathToFileURL(path.join(checkout,'.netlify/v1/functions/ssr/ssr.mjs')).href)).default;
  for(const slug of ['echoes-of-the-west-2026','fiddlers-green-2026','obv-wild-west-2026']){
   const route='/Other/Expeditions/'+slug;
   const response=await handler(new Request('https://www.k4studios.com'+route),{ip:'127.0.0.1',requestId:'local-expedition-verification',site:{id:site.id,url:'https://www.k4studios.com'},deploy:{id:'local-repair',context:'production'}});
   const html=await response.text();
   assert.equal(response.status,200);assert.ok(!html.includes('SMUGMUG_API_KEY is missing'));assert.ok(html.includes('Gallery connected'),'Gallery should load: '+slug);
   const imageCount=(html.match(/class="[^"]*\bimage-card\b[^" ]*"/g)||[]).length;
   assert.equal(imageCount,24,'First page must render all 24 gallery cards: '+slug);
   const count=html.match(/Showing images\s+([^<]+)from this gallery/)?.[1]||null;
   evidence.rows.push({checkout:path.relative(root,checkout),route,status:response.status,galleryConnected:true,imageCount,visibleRange:count});
  }
 }
 evidence.passed=true;
}finally{globalThis.fetch=originalFetch;console.error=originalError;if(originalKey===undefined)delete process.env.SMUGMUG_API_KEY;else process.env.SMUGMUG_API_KEY=originalKey;}
fs.writeFileSync('docs/expedition-runtime-repair-verification-2026-11-30.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence,null,2));
