import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {XMLParser} from 'fast-xml-parser';
import {parse} from 'parse5';
const base='tmp/merchant-controlled';
const roots={before:path.join(base,'baseline-1/dist'),after:path.join(base,'optimized-1/dist')};
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
function files(root){const result=[];function walk(folder){for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
 const file=path.join(folder,entry.name);if(entry.isDirectory())walk(file);else if(entry.isFile())result.push(path.relative(root,file));
}}walk(root);return result.sort();}
const before=files(roots.before),after=files(roots.after),afterSet=new Set(after),beforeSet=new Set(before);
const issues={},count=(kind,file)=>{issues[kind]||={count:0,examples:[]};issues[kind].count++;if(issues[kind].examples.length<12)issues[kind].examples.push(file);};
function stable(value){if(Array.isArray(value))return value.map(stable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));return value;}
const equal=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
function describe(html) {
 const meta=[],canonical=[],schema=[],props=[];let title='';
 function visit(node) {
  const attrs=Object.fromEntries((node.attrs||[]).map(attr=>[attr.name,attr.value]));
  if(node.tagName==='meta')meta.push(attrs);
  if(node.tagName==='link'&&attrs.rel==='canonical')canonical.push(attrs);
  if(node.tagName==='script'&&attrs.type==='application/ld+json') {
   const raw=(node.childNodes||[]).map(child=>child.value||'').join('');
   try{schema.push(JSON.parse(raw));}catch{schema.push({invalidBaselineJsonLd:raw});}
  }
  if(node.tagName==='astro-island') {
   try{props.push(JSON.parse(attrs.props||'{}'));}catch{props.push({invalidBaselineProps:attrs.props});}
  }
  if(node.tagName==='title')title=(node.childNodes||[]).map(child=>child.value||'').join('');
  for(const child of node.childNodes||[])visit(child);
 }
 visit(parse(html));
 meta.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 const text=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
 return {meta,canonical,schema,props,textHash:sha(text),title};
}
let html=0,otherFiles=0;
for(const file of before) {
 if(!afterSet.has(file)) {if(!file.startsWith('_astro'+path.sep))count('missingPublicFile',file);continue;}
 const previous=fs.readFileSync(path.join(roots.before,file)),next=fs.readFileSync(path.join(roots.after,file));
 if(file.endsWith('.html')) {
  const a=describe(previous.toString()),b=describe(next.toString());
  for(const field of ['meta','canonical','schema','props','textHash','title'])if(!equal(a[field],b[field]))count(field,file);
  html++;
 } else if(!file.startsWith('_astro'+path.sep)) {
  otherFiles++;if(!previous.equals(next))count('nonHtmlBytes',file);
 }
}
for(const file of after)if(!beforeSet.has(file)&&!file.startsWith('_astro'+path.sep))count('unexpectedPublicFile',file);
// Sitemap index child timestamps come from filesystem write times. Compare its
// URL set separately rather than treating ordinary build times as content loss.
if(issues.nonHtmlBytes?.examples.includes('sitemap-index.xml')) {
 const parser=new XMLParser({parseTagValue:false});
 const get=root=>parser.parse(fs.readFileSync(path.join(root,'sitemap-index.xml'),'utf8')).sitemapindex.sitemap.map(row=>row.loc);
 if(equal(get(roots.before),get(roots.after))){issues.sitemapIndexWriteTimes={count:1,expected:true};issues.nonHtmlBytes.count--;issues.nonHtmlBytes.examples=issues.nonHtmlBytes.examples.filter(file=>file!=='sitemap-index.xml');if(!issues.nonHtmlBytes.count)delete issues.nonHtmlBytes;}
}
const failures=Object.entries(issues).filter(([,value])=>!value.expected);
const report={checkedAt:new Date().toISOString(),htmlCompared:html,otherPublicFilesCompared:otherFiles,issues,
 assetGraphChanges:{removed:before.filter(file=>file.startsWith('_astro'+path.sep)&&!afterSet.has(file)).length,added:after.filter(file=>file.startsWith('_astro'+path.sep)&&!beforeSet.has(file)).length},
 passed:failures.length===0,scope:'Independent A only: identical route inventory, HTML metadata, canonicals, structured data, serialized hydration props, visible text, and non-bundle public files.'};
fs.writeFileSync('docs/build-controlled-output-comparison-2026-12-07.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));if(!report.passed)process.exitCode=1;
