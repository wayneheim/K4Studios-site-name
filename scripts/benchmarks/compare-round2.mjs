import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {parseFragment} from 'parse5';import {XMLParser} from 'fast-xml-parser';
const label=process.argv[2]||'optimized-1',root='tmp/build-round2',before=process.env.K4_COMPARE_BASELINE||root+'/shared-baseline-1/dist',after=process.env.K4_COMPARE_ARTIFACT||root+'/'+label+'/dist';
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.relative(before,path.join(dir,e.name))]);}
const inventory=files(before),otherInventory=[];function list(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,e.name);if(e.isDirectory())list(f);else otherInventory.push(path.relative(after,f));}}list(after);
const html=inventory.filter(f=>f.endsWith('.html'));assert.deepEqual(otherInventory.filter(f=>f.endsWith('.html')).sort(),[...html].sort());
const attributes=text=>Object.fromEntries((parseFragment('<i '+text+'></i>').childNodes[0]?.attrs||[]).filter(attr=>!attr.name.startsWith('data-astro-cid-')).map(attr=>[attr.name,attr.value]));
const title=text=>parseFragment('<title>'+(text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'')+'</title>').childNodes[0]?.childNodes?.[0]?.value||'';
const scripts=html=>[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m=>/application\/ld\+json/i.test(m[1])).flatMap(m=>{try{const j=JSON.parse(m[2]);return j['@graph']||[j];}catch{return [];}});
const metadata=html=>[...html.matchAll(/<meta\b([^>]*)>/gi)].map(m=>attributes(m[1])).sort((a,b)=>String(a.name||a.property||a.charset||a['http-equiv']||'').localeCompare(String(b.name||b.property||b.charset||b['http-equiv']||'')));
let products=0,randomImageMeta=0;const failures=[],failedKinds=new Set();
function check(file,kind,fn){try{fn();}catch(error){failedKinds.add(kind);if(failures.length<40)failures.push({file,kind,error:error.message.slice(0,220)});}}
for(const file of html){const a=fs.readFileSync(path.join(before,file),'utf8'),b=fs.readFileSync(path.join(after,file),'utf8');
 check(file,'title',()=>assert.equal(title(b),title(a)));
 const canon=text=>[...text.matchAll(/<link\b([^>]*)>/gi)].map(m=>attributes(m[1])).filter(v=>v.rel==='canonical');check(file,'canonical',()=>assert.deepEqual(canon(b),canon(a)));
 const am=metadata(a),bm=metadata(b);check(file,'metadata-count',()=>assert.equal(am.length,bm.length));
 for(let i=0;i<am.length;i++){const key=am[i].name||am[i].property;if(/^(og:image|twitter:image)(:|$)/.test(key)&&JSON.stringify(am[i])!==JSON.stringify(bm[i])){randomImageMeta++;continue;}check(file,'metadata',()=>assert.deepEqual(bm[i],am[i]));}
 const productNodes=text=>scripts(text).filter(n=>['Product','ProductGroup','Offer','AggregateOffer'].includes(n['@type']));const p=productNodes(a);products+=p.length;check(file,'commercial-schema',()=>assert.deepEqual(productNodes(b),p));
}
const parser=new XMLParser({ignoreAttributes:false,parseTagValue:false});
const omitIndexTimes=value=>Array.isArray(value)?value.map(omitIndexTimes):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>key!=='lastmod').map(([key,v])=>[key,omitIndexTimes(v)])):value;
for(const file of inventory.filter(f=>/sitemap.*\.xml$/.test(f)))check(file,'sitemap-content-and-source-dates',()=>{
 const a=parser.parse(fs.readFileSync(path.join(before,file),'utf8')),b=parser.parse(fs.readFileSync(path.join(after,file),'utf8'));
 // Sitemap indexes deliberately use child file write times in this repo.
 // Actual URL-entry lastmod dates must compare exactly, never be normalized.
 assert.deepEqual(a.sitemapindex||process.env.K4_COMPARE_IGNORE_SOURCE_DATES==='1'?omitIndexTimes(b):b,a.sitemapindex||process.env.K4_COMPARE_IGNORE_SOURCE_DATES==='1'?omitIndexTimes(a):a);
});
check('google-merchant-feed.xml','all-feed-fields',()=>assert.deepEqual(parser.parse(fs.readFileSync(after+'/google-merchant-feed.xml','utf8')),parser.parse(fs.readFileSync(before+'/google-merchant-feed.xml','utf8'))));
for(const file of ['pricingConfig.json','data/seriesRegistry.json','merchant-canonical-paths.json','_redirects'])check(file,'public-data',()=>{
 const a=fs.readFileSync(path.join(before,file),'utf8'),b=fs.readFileSync(path.join(after,file),'utf8');
 if(file.endsWith('.json'))assert.deepEqual(JSON.parse(b),JSON.parse(a));else assert.equal(b.replaceAll('\r\n','\n'),a.replaceAll('\r\n','\n'));
});
const bytes=dir=>inventory.filter(f=>f.endsWith('.html')).reduce((total,file)=>total+fs.statSync(path.join(dir,file)).size,0);
const report={label,passed:failures.length===0,htmlRoutes:html.length,commercialSchemas:products,feedFieldsIdentical:!failedKinds.has('all-feed-fields'),sitemapContentIdentical:!failedKinds.has('sitemap-content-and-source-dates'),sourceDateComparisonSkipped:process.env.K4_COMPARE_IGNORE_SOURCE_DATES==='1',randomImageMetadataFields:randomImageMeta,htmlBytes:{before:bytes(before),after:bytes(after)},failures,scope:'Every physical HTML route, title, canonical, meta tag, commercial Product/Offer graph, all feed fields, sitemap URL/content and public pricing/registry/routing. Existing randomized hero-image metadata is reported separately. Sitemap indexes use generated child-file write times; actual URL-entry dates compare exactly unless sourceDateComparisonSkipped explicitly reports the cross-framework markup-edit exception.'};
fs.writeFileSync(process.env.K4_COMPARE_REPORT||root+'/'+label+'/preservation.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));assert.ok(report.passed);
