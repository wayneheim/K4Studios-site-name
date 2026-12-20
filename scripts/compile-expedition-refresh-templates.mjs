import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {parse,serializeOuter} from 'parse5';
import { pinExpeditionAssets } from './lib/expedition-template-assets.mjs';
import sources from '../cloudflare-worker/src/expeditions/sources.generated.js';
const stage=process.argv[2]||'tmp/function-static-release/publish';
function document(html){const root=parse(html,{sourceCodeLocationInfo:true}),nodes=[];function walk(n){n.attributes=Object.fromEntries((n.attrs||[]).map(a=>[a.name,a.value]));nodes.push(n);for(const child of n.childNodes||[])walk(child);}walk(root);return nodes;}
const has=(n,name)=>(n.attributes.class||'').split(/\s+/).includes(name),outer=(html,n)=>html.slice(n.sourceCodeLocation.startOffset,n.sourceCodeLocation.endOffset);
function replaceRanges(html,rows){for(const [node,text]of rows.sort((a,b)=>b[0].sourceCodeLocation.startOffset-a[0].sourceCodeLocation.startOffset)){const location=node.sourceCodeLocation;html=html.slice(0,location.startOffset)+text+html.slice(location.endOffset);}return html;}
function set(n,key,value){const a=n.attrs.find(a=>a.name===key);if(a)a.value=value;else n.attrs.push({name:key,value});}
function pager(html,node){const nodes=document(outer(html,node)),rootHTML=outer(html,node),previous=nodes.find(n=>n.attributes['aria-label']==='Previous gallery page'),next=nodes.find(n=>n.attributes['aria-label']==='Next gallery page'),numbers=nodes.find(n=>has(n,'page-numbers')),number=nodes.find(n=>has(n,'page-number'));assert.ok(previous&&next&&numbers&&number);const values=replaceRanges(rootHTML,[[previous,'{{PREVIOUS}}'],[next,'{{NEXT}}'],[numbers,outer(rootHTML,numbers).replace(/>[\s\S]*<\/div>$/, '>{{NUMBERS}}</div>')]]);return {html:values,previous:outer(rootHTML,previous),next:outer(rootHTML,next),number:outer(rootHTML,number)};}
const galleries={};
for(const source of sources){const pages={},pageFolder=path.join(stage,'dist/Other/Expeditions',source.slug,'pages');
 const pageNumbers=[...new Set([1,...(fs.existsSync(pageFolder)?fs.readdirSync(pageFolder).filter(name=>/^\d+$/.test(name)).map(Number):[])])].sort((a,b)=>a-b);
 assert.ok(pageNumbers.every((page,index)=>page===index+1),'Downloaded gallery pages must be complete: '+source.slug);
 for(const page of pageNumbers){
  const file=path.join(stage,'dist/Other/Expeditions',source.slug,page>1?'pages/'+page:'','index.html'),html=fs.readFileSync(file,'utf8'),nodes=document(html);
  const grid=nodes.find(n=>has(n,'image-grid')),status=nodes.find(n=>has(n,'api-status')),top=nodes.find(n=>has(n,'pagination-region-top')),bottom=nodes.find(n=>has(n,'pagination-region-bottom')),card=nodes.find(n=>has(n,'image-card')),like=nodes.find(n=>n.nodeName==='astro-island'&&n.attributes['component-url']?.includes('ExpeditionLikeButton'));
  assert.ok(grid&&status&&top&&bottom&&card&&like,source.slug+' page '+page+' template regions');
  // The remote build may contain newer SmugMug images than the local snapshot.
  const firstKey=document(outer(html,card)).find(n=>n.attributes['data-lightbox-open']!==undefined)?.attributes['data-image-id'];
  assert.ok(/^[A-Za-z0-9_-]+$/.test(firstKey||''),'Missing built card image key');
  let cardHTML=outer(html,card).replace(new RegExp(firstKey,'g'),'{{KEY}}').replace(/Image\s+\d+/g,'Image {{NUMBER}}');
  const cardNodes=document(cardHTML),button=cardNodes.find(n=>n.attributes['data-lightbox-open']!==undefined),img=cardNodes.find(n=>n.nodeName==='img'),frame=cardNodes.find(n=>has(n,'image-frame'));
  const metadata=cardNodes.find(n=>has(n,'image-meta'));
  assert.ok(metadata&&has(metadata.parentNode,'image-card'),'Image numbers and IDs must be outside the image button: '+source.slug+' page '+page);
  set(button,'data-large-src','{{LARGE}}');set(button,'data-image-id','{{KEY}}');set(img,'src','{{THUMB}}');set(img,'width','{{WIDTH}}');set(img,'height','{{HEIGHT}}');set(img,'loading','{{LOADING}}');set(frame,'style','--image-aspect: {{WIDTH}} / {{HEIGHT}};');
  // Serialize the modified card once during preparation, never per request.
  const modifiedCard=cardNodes.find(n=>has(n,'image-card'));cardHTML=serializeOuter(modifiedCard);
  const likeNodes=document(outer(html,like)),likeNode=likeNodes.find(n=>n.nodeName==='astro-island');set(likeNode,'props','{{LIKE_PROPS}}');
  const likeHTML=serializeOuter(likeNode).replace(new RegExp(firstKey,'g'),'{{FIRST_KEY}}');
  pages[page]={html:replaceRanges(html,[[grid,'{{GRID}}'],[status,'{{STATUS}}'],[top,'{{TOP}}'],[bottom,'{{BOTTOM}}'],[like,'{{LIKE}}']]),gridOpen:html.slice(grid.sourceCodeLocation.startOffset,grid.sourceCodeLocation.startTag.endOffset),status:outer(html,status),card:cardHTML,top:pager(html,top),bottom:pager(html,bottom),like:likeHTML};
 }
 galleries[source.slug]={...source,pages};
}
const indexHTML=fs.readFileSync(path.join(stage,'dist/Other/Expeditions/index.html'),'utf8'),cards=document(indexHTML).filter(n=>has(n,'shoot-card'));
const output={version:1,galleries,index:{html:replaceRanges(indexHTML,cards.map((card,index)=>[card,'{{INDEX_'+index+'}}'])),cards:cards.map(card=>outer(indexHTML,card))}};
const assetOrigin=process.env.DEPLOY_URL||process.argv.find(argument=>argument.startsWith('--asset-origin='))?.slice('--asset-origin='.length);
assert.ok(assetOrigin,'Saved Expedition templates require DEPLOY_URL or --asset-origin=<immutable Netlify deployment URL>.');
const compiled=pinExpeditionAssets(output,assetOrigin);
fs.mkdirSync('tmp/function-budget-remainder',{recursive:true});
fs.writeFileSync('tmp/function-budget-remainder/expedition-templates.json',JSON.stringify(compiled));
console.log(JSON.stringify({galleries:Object.keys(galleries).length,pages:Object.values(galleries).reduce((n,g)=>n+Object.keys(g.pages).length,0),bytes:Buffer.byteLength(JSON.stringify(compiled)),assetOrigin}));
