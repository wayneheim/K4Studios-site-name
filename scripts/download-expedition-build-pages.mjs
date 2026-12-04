// Retrieve only the HTML made by a completed Netlify build. This never runs
// Astro or copies local build artifacts over a running development server.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {parse} from 'parse5';
import sources from '../cloudflare-worker/src/expeditions/sources.generated.js';
import {expeditionAssetOrigin} from './lib/expedition-template-assets.mjs';

const origin=expeditionAssetOrigin(process.argv[2]);
const deployId=new URL(origin).hostname.split('--')[0];
const stage=path.resolve('tmp/netlify-remote-expedition-release',deployId);
async function download(relative,slug){
  const response=await fetch(origin+'/'+relative,{redirect:'manual',signal:AbortSignal.timeout(30000)});
  assert.equal(response.status,200,'Missing Netlify build file: '+relative);
  const html=await response.text();
  assert.ok(!html.includes('k4-expedition-revision'),'Expected build HTML, received a saved refresh page: '+relative);
  if(slug)assert.ok(html.includes('data-expedition-slug="'+slug+'"'),'Wrong Expedition file: '+relative);
  const filename=path.join(stage,'dist',relative);
  fs.mkdirSync(path.dirname(filename),{recursive:true});fs.writeFileSync(filename,html);
  return html;
}
const pages={};
for(const source of sources){
  const base='Other/Expeditions/'+source.slug;
  const html=await download(base+'/index.html',source.slug),numbers=[];
  function walk(node){
    const attrs=Object.fromEntries((node.attrs||[]).map(attr=>[attr.name,attr.value]));
    if((attrs.class||'').split(/\s+/).includes('page-number')){
      const text=(node.childNodes||[]).map(child=>child.value||'').join('').trim();
      if(/^\d+$/.test(text))numbers.push(Number(text));
    }
    for(const child of node.childNodes||[])walk(child);
  }
  walk(parse(html));const count=Math.max(1,...numbers);pages[source.slug]=count;
  for(let start=2;start<=count;start+=4)await Promise.all(Array.from({length:Math.min(4,count-start+1)},(_,offset)=>
    download(base+'/pages/'+(start+offset)+'/index.html',source.slug)));
}
await download('Other/Expeditions/index.html');
const receipt={origin,stage,pages,htmlPages:1+Object.values(pages).reduce((sum,count)=>sum+count,0),localBuild:false};
fs.writeFileSync(path.join(stage,'download.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt));
