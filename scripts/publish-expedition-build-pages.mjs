// Publish build-generated HTML for the three existing refresh-enabled galleries.
// No worker deployment, source registration, policy/schedule or credential edits.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';
import {renderGallery,renderIndex} from '../cloudflare-worker/src/expeditions/render.js';
const root=process.cwd(),folder=path.join(root,'tmp/netlify-expedition-release');
const preparedFile=path.join(folder,'prepared.json');
const client=createImageCloudflareClient(root);
const suffix=key=>'r2/buckets/k4-expeditions-live/objects/'+key.split('/').map(encodeURIComponent).join('/');
async function read(key){const response=await client.request(suffix(key));assert.equal(response.status,200,'Missing published Expedition object: '+key);return response.json();}
async function put(key,body,type){const response=await client.request(suffix(key),{method:'PUT',headers:{'Content-Type':type,'Cache-Control':'public, max-age=0, s-maxage=60, must-revalidate'},body});assert.ok(response.ok,'Expedition object upload failed');await response.body?.cancel();}
if(!process.argv.includes('--publish')){
  fs.mkdirSync(folder,{recursive:true});
  const templates=JSON.parse(fs.readFileSync('tmp/function-budget-remainder/expedition-templates.json','utf8'));
  const registry=JSON.parse(fs.readFileSync('src/data/Other/Expeditions/registry.json','utf8')).filter(entry=>entry.refreshIntegration==='active');
  const before=await read('revision.json');
  const galleries=await Promise.all(registry.map(entry=>read('revisions/'+(before.galleries?.[entry.slug]||before.revision)+'/data/'+entry.slug+'.json')));
  assert.deepEqual(galleries.map(g=>g.slug),registry.map(g=>g.slug));
  const contentHash=crypto.createHash('sha256').update(JSON.stringify({galleries,templates})).digest('hex'),revision=contentHash.slice(0,20);
  const objects=[];
  for(const gallery of galleries){
    const count=Math.max(1,Math.ceil(gallery.images.length/24));
    for(let page=1;page<=count;page++)objects.push({key:'Other/Expeditions/'+gallery.slug+(page>1?'/pages/'+page:'')+'/index.html',body:renderGallery(templates.galleries[gallery.slug],gallery,page,revision),type:'text/html; charset=utf-8'});
    objects.push({key:'data/'+gallery.slug+'.json',body:JSON.stringify(gallery),type:'application/json; charset=utf-8'});
  }
  objects.push({key:'Other/Expeditions/index.html',body:renderIndex(templates.index,galleries,revision),type:'text/html; charset=utf-8'});
  for(const object of objects.filter(object=>object.type.startsWith('text/html'))){
    assert.ok(object.body.includes('/images/26water.png'),'Watermark missing from '+object.key);
    assert.ok(!/(?<![\w:/.\-])\/_astro\//.test(object.body),'Compile templates with an immutable asset origin before publishing: '+object.key);
    for(const match of object.body.matchAll(/(?:src|href|component-url)="(\/_astro\/[^"?]+)(?:\?[^" ]*)?"/g))assert.ok(fs.existsSync(path.join(root,'dist',match[1])),'Missing built asset: '+match[1]);
    const file=path.join(folder,'pages',object.key);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,object.body);
  }
  const assets=new Set(objects.flatMap(object=>[...object.body.matchAll(/(?:src|href|component-url|renderer-url)="(https:\/\/[^" ]+\/_astro\/[^" ]+)"/g)].map(match=>match[1])));
  await Promise.all([...assets].map(async url=>{
    const response=await fetch(url,{method:'HEAD',signal:AbortSignal.timeout(20000)});
    assert.equal(response.status,200,'Published template asset is missing: '+url);
    assert.match(response.headers.get('content-type')||'',/css|javascript/,'Template asset has an unexpected response: '+url);
  }));
  const next={revision,contentHash,pages:Object.fromEntries(galleries.map(g=>[g.slug,Math.max(1,Math.ceil(g.images.length/24))])),galleries:Object.fromEntries(galleries.map(g=>[g.slug,revision])),publishedAt:new Date().toISOString()};
  fs.writeFileSync(preparedFile,JSON.stringify({before,next,objects,templates}));
  console.log(JSON.stringify({prepared:true,revision,previousRevision:before.revision,galleries:galleries.length,htmlPages:objects.filter(o=>o.type.startsWith('text/html')).length,photoFilesDownloaded:0}));
}else{
  assert.ok(process.argv.includes('--netlify-assets-published'),'Publish the Netlify assets before updating saved Expedition HTML.');
  const prepared=JSON.parse(fs.readFileSync(preparedFile,'utf8'));
  assert.equal((await read('revision.json')).revision,prepared.before.revision,'Expedition content changed; prepare against the new revision before publishing.');
  for(let offset=0;offset<prepared.objects.length;offset+=4)await Promise.all(prepared.objects.slice(offset,offset+4).map(object=>put('revisions/'+prepared.next.revision+'/'+object.key,object.body,object.type)));
  assert.equal((await read('revision.json')).revision,prepared.before.revision,'Content changed while staging; previous pointer retained. Prepare and retry.');
  fs.writeFileSync(path.join(folder,'previous-templates.json'),JSON.stringify(await read('refresh/templates.json')));
  await put('refresh/templates.json',JSON.stringify(prepared.templates),'application/json');
  await put('revision.json',JSON.stringify(prepared.next),'application/json');
  assert.equal((await read('revision.json')).revision,prepared.next.revision);
  const receipt={publishedAt:new Date().toISOString(),previousRevision:prepared.before.revision,revision:prepared.next.revision,htmlPages:prepared.objects.filter(o=>o.type.startsWith('text/html')).length,existingGalleries:Object.keys(prepared.next.pages),workerDeployed:false,schedulesChanged:false,newRefreshRegistrations:0};
  const receiptPath=process.argv.find(argument=>argument.startsWith('--receipt='))?.slice('--receipt='.length)||path.join(folder,'receipt.json');
  fs.writeFileSync(receiptPath,JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
}
