import fs from 'node:fs';import assert from 'node:assert/strict';import {parse} from 'parse5';
const live=process.argv.includes('--live'),origin=live?'https://www.k4studios.com':'https://function-budget-remainder-20261130--k4studios.netlify.app';
const saved=JSON.parse(fs.readFileSync('src/data/Other/Expeditions/gallerySnapshots.generated.json')),rows=[];
function photos(html){const keys=[];function walk(n){const a=Object.fromEntries((n.attrs||[]).map(a=>[a.name,a.value]));if(Object.hasOwn(a,'data-lightbox-open'))keys.push(a['data-image-id']);for(const c of n.childNodes||[])walk(c);}walk(parse(html));return keys;}
async function request(route){const r=await fetch(origin+route,{redirect:'manual',signal:AbortSignal.timeout(30000)}),html=await r.text();assert.equal(r.status,200,route);const row={route,status:r.status,cacheControl:r.headers.get('cache-control'),cacheStatus:r.headers.get('cache-status'),age:r.headers.get('age'),revision:html.match(/name="k4-expedition-revision" content="([^"]+)"/)?.[1]||null};rows.push(row);return html;}
const revision=JSON.parse(await request('/Other/Expeditions/revision.json'));assert.match(revision.revision,/^[a-f0-9]{20}$/);
await request('/Other/Expeditions');assert.equal(rows.at(-1).revision,revision.revision);
let total=0,pages=0;for(const slug of Object.keys(saved.galleries)){
 const selected=revision.galleries?.[slug]||revision.revision;
 const snapshot=await fetch('https://expeditions-live.k4studios.com/revisions/'+selected+'/data/'+slug+'.json');assert.equal(snapshot.status,200);const gallery=await snapshot.json();
 const keys=[];for(let p=1;p<=Math.ceil(gallery.images.length/24);p++){const route='/Other/Expeditions/'+slug+(p>1?'?page='+p:'');const html=await request(route);keys.push(...photos(html));assert.equal(rows.at(-1).revision,selected);pages++;}assert.deepEqual(keys,gallery.images.map(i=>i.key),slug+' order and membership');total+=keys.length;
}
for(const route of ['/Other/Expeditions','/Other/Expeditions/echoes-of-the-west-2026','/Other/Expeditions/echoes-of-the-west-2026?page=2'])await request(route);
const script=await request('/expedition-refresh.v1.js');assert.ok(script.includes('data.galleries?.[slug]'));
const evidence={checkedAt:new Date().toISOString(),origin,passed:true,totalPhotographs:total,galleryPages:pages,rows,limitation:'Membership/order is compared with the current published snapshot, so legitimate uploads do not fail against an old build count. This general check does not time an upload; dedicated upload evidence and provider logs are separate.'};fs.writeFileSync('docs/expedition-refresh-'+(live?'hosted':'draft-check')+'-2026-11-30.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({passed:true,origin,totalPhotographs:total,galleryPages:pages,requests:rows.length}));
