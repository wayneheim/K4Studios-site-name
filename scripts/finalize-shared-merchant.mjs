import fs from 'node:fs/promises';
import path from 'node:path';
import {normalizeMerchantFiles} from './lib/normalize-merchant-files.mjs';
import {sharedMerchantEnabled} from '../src/data/commerce/sharedCatalog.server.js';
export async function canonicalizeMerchantSitemaps(root=process.cwd()) {
  const directory=path.join(root,'dist'),routing=JSON.parse(await fs.readFile(path.join(directory,'merchant-canonical-paths.json'),'utf8'));
  let changedEntries=0;
  for(const filename of (await fs.readdir(directory)).filter(name=>/sitemap.*\.xml$/.test(name))) {
    const file=path.join(directory,filename),original=await fs.readFile(file,'utf8');
    const updated=original.replace(/<loc>([^<]+)<\/loc>/g,(match,value)=>{
      const url=new URL(value.replaceAll('&amp;','&'));
      const id=url.pathname.match(/\/(i-[A-Za-z0-9]+)(?:-sketch|\/print\/[^/]+)?\/?$/)?.[1];
      if(!id||!routing.canonicalById[id]||/\/(?:Engrained|Archive|Archives|Archived|Expeditions)(?:\/|$)/i.test(url.pathname))return match;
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
  const files=[];
  async function walk(folder){for(const entry of await fs.readdir(folder,{withFileTypes:true})) {
    const file=path.join(folder,entry.name);if(entry.isDirectory())await walk(file);else if(entry.name.endsWith('.html'))files.push(file);
  }}
  await walk(directory);const {parsed,rewritten,links,workers}=await normalizeMerchantFiles(files,routing);
  const report={enabled:true,htmlFiles:files.length,parsed,rewritten,links,workers,sitemaps};console.log('[merchant-links] '+JSON.stringify(report));return report;
}
