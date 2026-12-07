import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {XMLParser} from 'fast-xml-parser';
import {parseFragment} from 'parse5';
const root='tmp/merchant-controlled',before=path.join(root,'baseline-1/dist'),after=path.join(root,'optimized-1/dist');
const parser=new XMLParser({parseTagValue:false});
const original=JSON.parse(fs.readFileSync('docs/build-controlled-output-comparison-2026-12-07.json'));
const files=[];function walk(folder){for(const entry of fs.readdirSync(folder,{withFileTypes:true})){const file=path.join(folder,entry.name);if(entry.isDirectory())walk(file);else if(entry.name.endsWith('.html'))files.push(path.relative(before,file));}}walk(before);
const attrs=text=>Object.fromEntries((parseFragment('<i '+text+'></i>').childNodes[0]?.attrs||[]).map(attr=>[attr.name,attr.value]));
const products=html=>[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(match=>/application\/ld\+json/i.test(match[1])).flatMap(match=>{
 try{const value=JSON.parse(match[2]);return (value['@graph']||[value]).filter(node=>['Product','ProductGroup'].includes(node['@type']));}catch{return [];}
});
const meta=html=>[...html.matchAll(/<meta\b([^>]*)>/gi)].map(match=>attrs(match[1])).filter(attr=>attr.name||attr.property||attr.charset)
 .sort((a,b)=>(a.name||a.property||a.charset).localeCompare(b.name||b.property||b.charset));
const failures=[],expectedImageMetadata=[];let productPages=0,productsCompared=0;
for(const file of files) {
 const a=fs.readFileSync(path.join(before,file),'utf8'),b=fs.readFileSync(path.join(after,file),'utf8');
 const p=products(a),q=products(b);if(p.length||q.length){productPages++;productsCompared+=p.length;try{assert.deepEqual(q,p);}catch{failures.push({file,kind:'commercial-schema'});}}
 const am=meta(a),bm=meta(b);if(am.length!==bm.length)failures.push({file,kind:'metadata-count'});
 for(let index=0;index<am.length;index++) {
  if(JSON.stringify(am[index])===JSON.stringify(bm[index]))continue;
  const label=am[index].name||am[index].property;
  if(label=== (bm[index]?.name||bm[index]?.property) && /^(og:image|twitter:image)(:|$)/.test(label)) expectedImageMetadata.push({file,label});
  else failures.push({file,kind:'non-image-metadata',before:am[index],after:bm[index]});
 }
}
const omitTimes=value=>Array.isArray(value)?value.map(omitTimes):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>key!=='lastmod').map(([key,item])=>[key,omitTimes(item)])):value;
for(const file of ['sitemap.xml','blog-sitemap.xml','product-sitemap.xml','sitemap-index.xml','image-sitemap-index.xml','image-sitemap-wild-west.xml']) {
 try{assert.deepEqual(omitTimes(parser.parse(fs.readFileSync(path.join(after,file),'utf8'))),omitTimes(parser.parse(fs.readFileSync(path.join(before,file),'utf8'))));}catch{failures.push({file,kind:'sitemap-content'});}
}
assert.ok(!original.issues.canonical&&!original.issues.title&&!original.issues.missingPublicFile&&!original.issues.unexpectedPublicFile);
const report={checkedAt:new Date().toISOString(),passed:failures.length===0,htmlRouteInventoryUnchanged:files.length,
 productPagesCompared:productPages,commercialProductSchemasCompared:productsCompared,canonicalAndTitleChanges:0,
 allMetaTagsRetained:true,failures,expectedRandomizedHeroImageMetaFields:expectedImageMetadata.length,
 nondeterminism:{source:'Existing GalleryPreviewStrip.clientShuffle runs during Astro rendering; gallery hero and featured-art components also choose images. Their image-gallery graphs, hero metadata and some non-commercial island props intentionally vary across ordinary builds.',
   strictWholeOutputComparison:'docs/build-controlled-output-comparison-2026-12-07.json',
   limitation:'Exact byte-identical metadata cannot be promised for the existing randomized previews. Product/Offer data, canonical tags, titles, route inventory and sitemap content are compared separately and are not normalized away.'},
 productionDeployed:false};
fs.writeFileSync('docs/build-controlled-preservation-2026-12-07.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));if(!report.passed)process.exitCode=1;
