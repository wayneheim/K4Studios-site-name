import fs from 'node:fs/promises';
import path from 'node:path';
import {parse} from 'parse5';
import {canonicalMerchantLink} from '../src/lib/commerce/merchantRedirects.mjs';
import {sharedMerchantEnabled} from '../src/data/commerce/sharedCatalog.server.js';
export async function canonicalizeMerchantSitemaps(root=process.cwd()) {
  const directory=path.join(root,'dist'),routing=JSON.parse(await fs.readFile(path.join(directory,'merchant-canonical-paths.json'),'utf8'));
  let changedEntries=0;
  for(const filename of (await fs.readdir(directory)).filter(name=>/sitemap.*\.xml$/.test(name))) {
    const file=path.join(directory,filename),original=await fs.readFile(file,'utf8');
    const updated=original.replace(/<loc>([^<]+)<\/loc>/g,(match,value)=>{
      const url=new URL(value.replaceAll('&amp;','&'));
      const id=url.pathname.match(/\/(i-[A-Za-z0-9]+)(?:-sketch|\/print\/[^/]+)?\/?$/)?.[1];
      if(!id||!routing.canonicalById[id]||/\/(?:Archive|Archives|Archived|Expeditions)(?:\/|$)/i.test(url.pathname))return match;
      const canonical='https://www.k4studios.com'+routing.canonicalById[id];
      if(canonical===url.href)return match;
      changedEntries++;return '<loc>'+canonical+'</loc>';
    });
    if(updated!==original)await fs.writeFile(file,updated);
  }
  return {changedEntries};
}
export async function finalizeSharedMerchant(root=process.cwd()) {
  if(!sharedMerchantEnabled())return {enabled:false};
  const sitemaps=await canonicalizeMerchantSitemaps(root);
  const directory=path.join(root,'dist'),routing=JSON.parse(await fs.readFile(path.join(directory,'merchant-canonical-paths.json'),'utf8'));
  const files=[];let rewritten=0,links=0;
  async function walk(folder){for(const entry of await fs.readdir(folder,{withFileTypes:true})) {
    const file=path.join(folder,entry.name);if(entry.isDirectory())await walk(file);else if(entry.name.endsWith('.html'))files.push(file);
  }}
  await walk(directory);let cursor=0;
  await Promise.all(Array.from({length:8},async()=>{
    while(cursor<files.length) {
      const file=files[cursor++],original=await fs.readFile(file,'utf8'),document=parse(original,{sourceCodeLocationInfo:true}),replacements=[];
      function visit(node) {
        if(node.tagName==='script'&&node.attrs?.some(attr=>attr.name==='type'&&attr.value==='application/ld+json')) {
          const raw=(node.childNodes||[]).map(child=>child.value||'').join('');
          try {
            const data=JSON.parse(raw);let changed=false;
            function rewrite(value) {
              if(typeof value==='string'&&/^\/(?:Galleries|Other)\/|^https:\/\/www\.k4studios\.com\/(?:Galleries|Other)\//.test(value)) {
                const target=canonicalMerchantLink(value,routing);
                if(target!==value){changed=true;return target;}
              }
              if(Array.isArray(value))return value.map(rewrite);
              if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,rewrite(item)]));
              return value;
            }
            const updated=rewrite(data),location=node.sourceCodeLocation;
            if(changed&&location?.startTag&&location?.endTag)replacements.push({start:location.startTag.endOffset,end:location.endTag.startOffset,text:JSON.stringify(updated).replace(/</g,'\\u003c')});
          } catch { /* Existing unrelated invalid JSON-LD is reported by its own page audit. */ }
        }
        if(node.tagName==='a') {
          const attr=node.attrs?.find(attr=>attr.name==='href');
          if(attr&&/^\/(?:Galleries|Other)\/|^https:\/\/www\.k4studios\.com\/(?:Galleries|Other)\//.test(attr.value)) {
            const target=canonicalMerchantLink(attr.value,routing);
            const url=new URL(target,'https://www.k4studios.com');
            const value=attr.value.startsWith('/')?url.pathname+url.search+url.hash:target;
            if(value!==attr.value) {
              const location=node.sourceCodeLocation?.attrs?.href;
              if(location)replacements.push({start:location.startOffset,end:location.endOffset,text:'href="'+value.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"'});
            }
          }
        }
        for(const child of node.childNodes||[])visit(child);
      }
      visit(document);let result=original;
      for(const change of replacements.sort((a,b)=>b.start-a.start))result=result.slice(0,change.start)+change.text+result.slice(change.end);
      if(result!==original){await fs.writeFile(file,result);rewritten++;links+=replacements.length;}
    }
  }));
  const report={enabled:true,htmlFiles:files.length,rewritten,links,sitemaps};console.log('[merchant-links] '+JSON.stringify(report));return report;
}
