import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import dotenv from 'dotenv';
import {mapLimited} from './lib/map-limited.mjs';

export async function generateExpeditionSnapshots(root=process.cwd()) {
  // Astro's config module runner must leave these CommonJS helpers to Node.
  // Resolving from the explicit checkout also works when Vite bundles config.
  const require=createRequire(path.join(root,'package.json'));
  const converter=require('./netlify/lib/expedition-converter.cjs');
  const scrapeParser=require('./netlify/lib/photo-shoot-26-api.cjs');
  const localFile=path.join(root,'.env.local');
  const key=process.env.SMUGMUG_API_KEY || (fs.existsSync(localFile)?dotenv.parse(fs.readFileSync(localFile)).SMUGMUG_API_KEY:'');
  if(!key)throw Error('A SmugMug build key is required to refresh static Expedition galleries.');
  const bundled=await build({stdin:{contents:"export {getPublicSmugMugGalleryPage} from './src/lib/smugmug.ts'; export {expeditions} from './src/data/Other/Expeditions/shoots.ts';",resolveDir:root},bundle:true,write:false,format:'esm',platform:'node',define:{'import.meta.env.SMUGMUG_API_KEY':'undefined'}});
  const {getPublicSmugMugGalleryPage,expeditions}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
  const previousKey=process.env.SMUGMUG_API_KEY,previousWarn=console.warn;
  const galleries={},pages={};
  const savedFile=path.join(root,'src/data/Other/Expeditions/gallerySnapshots.generated.json');
  const saved=fs.existsSync(savedFile)?JSON.parse(fs.readFileSync(savedFile,'utf8')):{galleries:{}};
  try {
    process.env.SMUGMUG_API_KEY=key;
    console.warn=()=>{}; // Upstream URLs may contain an API key; keep them out of logs.
    const results=await mapLimited(expeditions,2,async expedition=>{
      if(expedition.refreshIntegration==='pending'){
        // Interim, explicitly selected by Wayne: converted galleries use their
        // saved master until refresh registration receives separate approval.
        const records=scrapeParser.parseGalleryData(fs.readFileSync(path.join(root,expedition.sourceDataset),'utf8'))
          .filter(image=>image.id.toLowerCase()!=='i-k4studios');
        return {slug:expedition.slug,gallery:converter.sourceSnapshot(records,expedition,saved.galleries[expedition.slug]?.images||[]),pageCount:Math.max(1,Math.ceil(records.length/24))};
      }
      const options={nickname:'wayne-heim',galleryPath:new URL(expedition.galleryUrl).pathname,pageSize:100,includePrices:false};
      const first=await getPublicSmugMugGalleryPage({...options,page:1});
      const images=[...first.images];
      for(let page=2;page<=first.pageCount;page++) images.push(...(await getPublicSmugMugGalleryPage({...options,page})).images);
      if(images.length!==first.total || new Set(images.map(image=>image.key)).size!==images.length)throw Error('Gallery snapshot is incomplete.');
      return {slug:expedition.slug,gallery:{name:first.name,webUrl:first.webUrl,total:first.total,images,prices:[]},pageCount:Math.max(1,Math.ceil(images.length/24))};
    });
    for(const result of results){galleries[result.slug]=result.gallery;pages[result.slug]=result.pageCount;}
  }catch{throw Error('Static Expedition refresh failed; no partial snapshot was written.');}
  finally{console.warn=previousWarn;if(previousKey===undefined)delete process.env.SMUGMUG_API_KEY;else process.env.SMUGMUG_API_KEY=previousKey;}
  const output={generatedAt:new Date().toISOString(),galleries};
  fs.writeFileSync(path.join(root,'src/data/Other/Expeditions/gallerySnapshots.generated.json'),JSON.stringify(output)+'\n');
  fs.writeFileSync(path.join(root,'netlify/edge-functions/_shared/expeditionStaticPages.generated.js'),'// Generated public pagination counts; no API credentials.\nexport default '+JSON.stringify(pages)+';\n');
  console.log('[expeditions-static] '+Object.keys(galleries).length+' galleries; '+Object.values(galleries).reduce((n,g)=>n+g.total,0)+' photographs; '+Object.values(pages).reduce((n,p)=>n+p,0)+' static gallery pages');
  return output;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await generateExpeditionSnapshots();
