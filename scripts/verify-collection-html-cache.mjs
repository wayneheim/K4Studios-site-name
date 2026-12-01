// Local SSR checks or a small, explicit hosted CDN check. No browser crawl.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {parse} from 'parse5';
import {galleryData} from '../src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color.mjs';
const origin=process.env.COLLECTION_CACHE_TEST_ORIGIN||'http://127.0.0.1:4344';
const hosted=process.argv.includes('--hosted');
assert.ok(hosted?new URL(origin).hostname==='image-r2-test-20261130--k4studios.netlify.app':['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const route='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color/all';
const visible=galleryData.filter(image=>image.id&&image.id!=='i-k4studios'&&!['hidden','hide','ghost','non','none',''].includes(String(image.visibility??'show').trim().toLowerCase()));
const expected=theme=>new Set(visible.filter(image=>!theme||image.themes?.[theme]).map(image=>image.id));
const rows=[];
async function check(label,query='',theme='',headers={}){
 const start=performance.now(),response=await fetch(origin+route+query,{headers,redirect:'manual',signal:AbortSignal.timeout(60000)}),ttfbMs=Math.round(performance.now()-start);
 assert.equal(response.status,200,label);const html=await response.text();
 const ids=[],icons=[];
 function walk(node,inDock=false){const a=Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));const classes=(a.class||'').split(/\s+/);inDock=inDock||classes.includes('dock-tombstone');if(classes.includes('ssr-card'))ids.push(a.id);if(inDock&&node.nodeName==='img')icons.push(a.src);for(const child of node.childNodes||[])walk(child,inDock);}
 walk(parse(html));assert.deepEqual(new Set(ids),expected(theme),label+' has exactly the correct artwork set');
 assert.equal(icons.length,31);assert.ok(icons.every(src=>src?.startsWith('/jumpbar/')),'Icons have direct static src URLs before JavaScript');
 assert.match(response.headers.get('cache-control')||'',/max-age=0/);
 assert.match(response.headers.get('netlify-vary')||'',/\bquery\b/);
 if(!hosted)assert.equal(response.headers.get('netlify-cdn-cache-control'),'public, durable, max-age=86400, stale-while-revalidate=60');
 const row={label,query,status:response.status,artworks:ids.length,staticIcons:icons.length,ttfbMs,totalMs:Math.round(performance.now()-start),cacheStatus:response.headers.get('cache-status'),age:response.headers.get('age'),browserCache:response.headers.get('cache-control'),cdnCache:response.headers.get('netlify-cdn-cache-control'),vary:response.headers.get('netlify-vary'),robots:response.headers.get('x-robots-tag'),bodySha256:crypto.createHash('sha256').update(html).digest('hex')};rows.push(row);console.log(JSON.stringify(row));return row;
}
await check('ordinary-first');
const repeat=await check('ordinary-repeat');
const refresh=await check('ordinary-refresh','','',{'Cache-Control':'max-age=0'});
await check('theme-first','?theme=frontier-women','frontier-women');
const themeRepeat=await check('theme-repeat','?theme=frontier-women','frontier-women');
await check('second-theme','?theme=cowboys-and-horses','cowboys-and-horses');
const themeSecondRepeat=await check('second-theme-repeat','?theme=cowboys-and-horses','cowboys-and-horses');
const ordinaryAgain=await check('ordinary-after-themes');
if(hosted){
 for(const row of [repeat,refresh,themeRepeat,themeSecondRepeat,ordinaryAgain])assert.match(row.cacheStatus||'',/"Netlify (?:Edge|Durable)";[^,]*\bhit\b/,row.label+' is served from CDN cache');
 assert.match(themeRepeat.robots||'',/noindex/,'Existing theme noindex protection survives caching');
 assert.notEqual(repeat.bodySha256,themeRepeat.bodySha256);
 assert.equal(repeat.bodySha256,ordinaryAgain.bodySha256,'Theme requests cannot poison the ordinary page cache');
}
const evidence={checkedAt:new Date().toISOString(),origin,mode:hosted?'hosted CDN':'loopback SSR; no CDN simulation',pageGets:rows.length,hostedPageGets:hosted?rows.length:0,rows,passed:true};
fs.writeFileSync('docs/collection-html-cache-'+(hosted?'hosted':'local')+'-2026-11-30.json',JSON.stringify(evidence,null,2)+'\n');
