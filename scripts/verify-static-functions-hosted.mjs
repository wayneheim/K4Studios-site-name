import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';
import {parse} from 'parse5';
const deployment=JSON.parse(fs.readFileSync('docs/static-functions-deployment-2026-11-30.json'));
const origin='https://www.k4studios.com',stage=JSON.parse(fs.readFileSync('docs/static-functions-prepared-2026-11-30.json')).stage;
const artwork='/Galleries/Fine-Art-Photography/Architecture/Gallery/i-2NT6fPf';
const all='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color/all';
const expedition='/Other/Expeditions/echoes-of-the-west-2026';
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const withoutHostingComment=bytes=>Buffer.from(bytes.toString('utf8').replace(/\n<!-- This site is hosted on Netlify\.[\s\S]*?-->\n?/g,''));
const rows=[];
let originChecks=0;
function identity(bytes){
 const result={cards:[],photos:[],schema:[],canonical:[]};
 function walk(node){
  const a=Object.fromEntries((node.attrs||[]).map(attr=>[attr.name,attr.value]));
  if((a.class||'').split(/\s+/).includes('ssr-card'))result.cards.push(a.id);
  if(Object.hasOwn(a,'data-lightbox-open'))result.photos.push(a['data-image-id']);
  if(node.nodeName==='link'&&a.rel==='canonical')result.canonical.push(a.href);
  if(node.nodeName==='script'&&a.type==='application/ld+json')result.schema.push((node.childNodes||[]).map(n=>n.value||'').join(''));
  for(const child of node.childNodes||[])walk(child);
 }
 walk(parse(bytes.toString('utf8')));return result;
}
async function read(label,route,{status=200,file,location}={}){
 const r=await fetch(origin+route,{redirect:'manual',signal:AbortSignal.timeout(30000)}),bytes=Buffer.from(await r.arrayBuffer());
 const row={label,route,status:r.status,location:r.headers.get('location'),cacheStatus:r.headers.get('cache-status'),cacheControl:r.headers.get('cache-control'),robots:r.headers.get('x-robots-tag'),requestId:r.headers.get('x-nf-request-id'),bytes:bytes.length};
 rows.push(row);console.log(JSON.stringify(row));assert.equal(r.status,status,label);
 if(location)assert.equal(new URL(r.headers.get('location'),origin).pathname,location);
 if(file){
  const saved=fs.readFileSync(path.join(stage,'dist',file));
  if(digest(bytes)===digest(saved))row.exactStaticFile=true;
  else {
   // Cloudflare's existing font optimization rewrites public HTML. Compare
   // content identity there and verify exact bytes at the Netlify deployment.
   assert.ok(r.headers.get('cf-ray'),'Unexplained response transformation: '+label);
   assert.deepEqual(identity(bytes),identity(saved),'Public content changed: '+label);
   const direct=await fetch(deployment.deploy_url+route,{redirect:'manual',signal:AbortSignal.timeout(30000)});
   originChecks++;assert.equal(direct.status,200,label+' direct origin');
   assert.equal(digest(withoutHostingComment(Buffer.from(await direct.arrayBuffer()))),digest(saved),'Origin must match saved static HTML: '+label);
   row.exactStaticFileAtOrigin=true;row.publicContentIdentity=true;row.publicHtmlTransform='Existing Cloudflare font optimization';
  }
 }
 return bytes;
}
await read('known-sketch',artwork+'-sketch',{status:301,location:artwork});
await read('unlisted-sketch','/Galleries/Test/i-staticRetirementProbe-sketch',{status:301,location:'/Galleries/Test/i-staticRetirementProbe'});
await read('retired-renderer','/internal/merchant-sketch'+artwork,{status:410});
await read('clean-artwork',artwork,{file:artwork+'/index.html'});
await read('collection',all,{file:all+'/index.html'});
await read('theme',all+'?theme=frontier-women',{file:all+'/themes/frontier-women/index.html'});
await read('unknown-theme',all+'?theme=not-a-real-theme',{file:all+'/themes/__empty/index.html'});
await read('expedition-index','/Other/Expeditions',{file:'Other/Expeditions/index.html'});
await read('expedition-first-page',expedition,{file:expedition+'/index.html'});
await read('expedition-second-page',expedition+'?page=2',{file:expedition+'/pages/2/index.html'});
const feed=await read('merchant-feed','/google-merchant-feed.xml',{file:'google-merchant-feed.xml'});
assert.ok(!/<g:link>[^<]*-sketch<\/g:link>/.test(feed.toString('utf8')));
const evidence={checkedAt:new Date().toISOString(),origin,deployment:deployment.deploy_id,passed:true,requests:rows.length+originChecks,rows,browserUsed:false,assetsFetched:false};
fs.writeFileSync('docs/static-functions-hosted-2026-11-30.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({passed:true,requests:evidence.requests,deployment:evidence.deployment}));
