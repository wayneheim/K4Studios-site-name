import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {parse} from 'parse5';
import {assertMerchantBridgeArtifact} from './assert-merchant-bridge-artifact.mjs';

const root=process.cwd(),manifest=JSON.parse(fs.readFileSync('src/data/collectionStaticViews.generated.json'));
const rows=[];
function parseCards(html){
  const ids=[];
  function walk(node){const a=Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));if((a.class||'').split(/\s+/).includes('ssr-card'))ids.push(a.id);for(const child of node.childNodes||[])walk(child);}
  walk(parse(html));return ids;
}
const visible=images=>images.filter(image=>!['hidden','hide','ghost','non','none',''].includes(String(image.visibility??'show').trim().toLowerCase())&&image.id!=='i-k4studios');
for(const [route,entry] of Object.entries(manifest.routes)){
  const source=fs.readFileSync(path.join(root,entry.component.slice(1)),'utf8');
  assert.match(source,/export const prerender = true/);
  const imports=[...source.matchAll(/import\s*\{\s*galleryData(?:\s+as\s+(\w+))?\s*\}\s*from\s*["'](@\/data\/[^"']+\.mjs)["']/g)];
  const datasets=await Promise.all(imports.map(async match=>({alias:match[1]||'galleryData',images:(await import(pathToFileURL(path.join(root,'src',match[2].slice(2))).href)).galleryData})));
  assert.ok(datasets.length,route+' has data');
  for(const theme of ['',...entry.themes,'__empty']){
    const filename=path.join('dist',route,theme?'themes/'+theme:'','index.html');
    assert.ok(fs.existsSync(filename),'Missing static HTML '+filename);
    const html=fs.readFileSync(filename,'utf8'),ids=parseCards(html);
    const nativeAlias=route.includes('/Native-Americans/')&&/^na-narrative-/.test(theme);
    const data=visible((datasets.find(d=>d.alias===(nativeAlias?'narrativeGalleryData':'portraitGalleryData'))||datasets[0]).images);
    const expected=data.filter(image=>!theme||image.themes?.[theme]).map(image=>image.id);
    assert.deepEqual(new Set(ids),new Set(expected),route+' theme '+theme+' exact membership');
    if(theme)assert.match(html,/<meta[^>]*name="robots"[^>]*content="noindex,\s*follow"/);
    rows.push({route,theme,artworks:ids.length,bytes:Buffer.byteLength(html)});
  }
}
const merchant=assertMerchantBridgeArtifact(root);
let sketchFiles=0;function scan(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory()){if(/-sketch$/i.test(entry.name)&&fs.existsSync(path.join(file,'index.html')))sketchFiles++;scan(file);}}}scan('dist');
assert.equal(sketchFiles,0,'No legacy Sketch pages may remain in the build');

// Every Expedition image must occur once across physical pagination files.
const snapshot=JSON.parse(fs.readFileSync('src/data/Other/Expeditions/gallerySnapshots.generated.json'));
const expeditionRows=[];
for(const [slug,gallery] of Object.entries(snapshot.galleries)){
 const seen=[];
 const pageCount=Math.max(1,Math.ceil(gallery.images.length/24));
 for(let page=1;page<=pageCount;page++){
  const route='/Other/Expeditions/'+slug+(page>1?'/pages/'+page:'');
  const html=fs.readFileSync(path.join('dist',route,'index.html'),'utf8');
  const keys=[];
  function readImageButtons(node){
    const attrs=Object.fromEntries((node.attrs||[]).map(attr=>[attr.name,attr.value]));
    if(Object.hasOwn(attrs,'data-lightbox-open'))keys.push(attrs['data-image-id']);
    for(const child of node.childNodes||[])readImageButtons(child);
  }
  readImageButtons(parse(html));
  assert.deepEqual(keys,gallery.images.slice((page-1)*24,page*24).map(image=>image.key),route+' exact pagination');
  assert.ok(html.includes('Gallery connected'));
  assert.ok(!html.includes('SMUGMUG_API_KEY'));
  seen.push(...keys);expeditionRows.push({route,images:keys.length,bytes:Buffer.byteLength(html)});
 }
 assert.equal(new Set(seen).size,gallery.total,slug+' complete, unique gallery');
}
assert.ok(fs.existsSync('dist/Other/Expeditions/index.html'));
const builtManifest=fs.readdirSync('.netlify/build').find(name=>/^manifest_.*\.mjs$/.test(name));
const built=await import(pathToFileURL(path.join(root,'.netlify/build',builtManifest)).href);
const routeData=built.manifest.routes.map(row=>row.routeData||row);
const dynamic=routeData.filter(row=>row.prerender===false);
assert.ok(dynamic.every(row=>!String(row.component).includes('/Expeditions/')&&!String(row.component).endsWith('/all.astro')&&!String(row.component).includes('/internal/merchant-sketch/')),'Retired routes cannot remain dynamic');
const evidence={checkedAt:new Date().toISOString(),passed:true,staticCollections:Object.keys(manifest.routes).length,staticThemeViews:rows.length-Object.keys(manifest.routes).length,legacySketchFiles:sketchFiles,merchant,rows,expeditionRows,dynamicRoutes:dynamic.map(row=>({route:row.route,component:row.component})),hostedRequests:0};
fs.writeFileSync('docs/static-functions-local-2026-11-30.json',JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({passed:true,staticCollections:evidence.staticCollections,staticThemeViews:evidence.staticThemeViews,legacySketchFiles:0,expeditionPages:expeditionRows.length,dynamicRoutes:evidence.dynamicRoutes}));
