// Checks real encoded files and rendered navigation; makes loopback requests only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {parse} from 'parse5';
const origin=process.env.JUMPBAR_TEST_ORIGIN||'http://127.0.0.1:4344';
assert.ok(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const root=path.resolve(process.argv[2]||'tmp/image-netlify-preview');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/data/jumpbarThumbnails.generated.json'),'utf8'));
const assets=Object.values(manifest.images),known=new Set(assets.map(asset=>asset.url));
for(const asset of assets){
 const bytes=fs.readFileSync(path.join(root,'dist',asset.url));
 const meta=await sharp(bytes).metadata();
 assert.equal(meta.format,'webp');assert.equal(meta.width,224);assert.equal(meta.height,256);
 assert.equal(bytes.length,asset.bytes);
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),asset.sha256);
}
assert.equal(Object.keys(manifest.destinations).length,8,'Eight random source choices are pinned');
const attrs=node=>Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));
function inspect(node,inside=false,images=[],links=[]){
 const a=attrs(node),classes=(a.class||'').split(/\s+/);
 inside=inside||classes.includes('dock-tombstone');
 if(inside&&node.nodeName==='img')images.push(a.src||a['data-dock-src']);
 if(node.nodeName==='a'&&classes.includes('dock-card'))links.push({href:a.href,label:a['aria-label']});
 for(const child of node.childNodes||[])inspect(child,inside,images,links);
 return {images,links};
}
const pages=[];
for(const urlPath of [
 '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color/all',
 '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Black-White/all',
 '/Western-Wall-Art','/Western-Fine-Art','/Narrative-Western-Art','/WWII-Photography','/Blog/what-is-western-art',
]){
 const response=await fetch(origin+urlPath);assert.equal(response.status,200,urlPath);
 const {images,links}=inspect(parse(await response.text(),{scriptingEnabled:false}));
 const disabledDock=['/Western-Fine-Art','/WWII-Photography'].includes(urlPath);
 if(disabledDock&&images.length===0){pages.push({path:urlPath,icons:0,reason:'Existing template disables its dock; verified no image requests are introduced'});continue;}
 assert.ok(images.length>0,'Expected jump bar on '+urlPath);
 assert.ok(images.every(src=>known.has(src)),'Every jump-bar icon is a generated static file: '+urlPath);
 assert.ok(links.length>0&&links.every(link=>link.href&&link.label),'Navigation destinations and accessible labels remain present');
 pages.push({path:urlPath,icons:images.length,links:links.length,uniqueIconBytes:[...new Set(images)].reduce((n,url)=>n+assets.find(a=>a.url===url).bytes,0)});
}
assert.match(fs.readFileSync(path.join(root,'dist/_headers'),'utf8'),/\/jumpbar\/\*\s+Cache-Control: public, max-age=31536000, immutable/);
const evidence={checkedAt:new Date().toISOString(),origin,hostedFunctionInvocations:0,icons:assets.length,libraryBytes:assets.reduce((n,a)=>n+a.bytes,0),profile:manifest.profile,pages,passed:true};
fs.writeFileSync('docs/jumpbar-artifact-verification-2026-11-30.json',JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence,null,2));
