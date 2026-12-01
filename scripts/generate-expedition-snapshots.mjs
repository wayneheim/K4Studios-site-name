import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import dotenv from 'dotenv';

export async function generateExpeditionSnapshots(root=process.cwd()) {
  const localFile=path.join(root,'.env.local');
  const key=process.env.SMUGMUG_API_KEY || (fs.existsSync(localFile)?dotenv.parse(fs.readFileSync(localFile)).SMUGMUG_API_KEY:'');
  if(!key)throw Error('A SmugMug build key is required to refresh static Expedition galleries.');
  const bundled=await build({stdin:{contents:"export {getPublicSmugMugGalleryPage} from './src/lib/smugmug.ts'; export {expeditions} from './src/data/Other/Expeditions/shoots.ts';",resolveDir:root},bundle:true,write:false,format:'esm',platform:'node',define:{'import.meta.env.SMUGMUG_API_KEY':'undefined'}});
  const {getPublicSmugMugGalleryPage,expeditions}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
  const previousKey=process.env.SMUGMUG_API_KEY,previousWarn=console.warn;
  const galleries={},pages={};
  try {
    process.env.SMUGMUG_API_KEY=key;
    console.warn=()=>{}; // Upstream URLs may contain an API key; keep them out of logs.
    for(const expedition of expeditions){
      const options={nickname:'wayne-heim',galleryPath:new URL(expedition.galleryUrl).pathname,pageSize:100,includePrices:false};
      const first=await getPublicSmugMugGalleryPage({...options,page:1});
      const images=[...first.images];
      for(let page=2;page<=first.pageCount;page++) images.push(...(await getPublicSmugMugGalleryPage({...options,page})).images);
      if(images.length!==first.total || new Set(images.map(image=>image.key)).size!==images.length)throw Error('Gallery snapshot is incomplete.');
      galleries[expedition.slug]={name:first.name,webUrl:first.webUrl,total:first.total,images,prices:[]};
      pages[expedition.slug]=Math.max(1,Math.ceil(images.length/24));
    }
  }catch{throw Error('Static Expedition refresh failed; no partial snapshot was written.');}
  finally{console.warn=previousWarn;if(previousKey===undefined)delete process.env.SMUGMUG_API_KEY;else process.env.SMUGMUG_API_KEY=previousKey;}
  const output={generatedAt:new Date().toISOString(),galleries};
  fs.writeFileSync(path.join(root,'src/data/Other/Expeditions/gallerySnapshots.generated.json'),JSON.stringify(output)+'\n');
  fs.writeFileSync(path.join(root,'netlify/edge-functions/_shared/expeditionStaticPages.generated.js'),'// Generated public pagination counts; no API credentials.\nexport default '+JSON.stringify(pages)+';\n');
  console.log('[expeditions-static] '+Object.keys(galleries).length+' galleries; '+Object.values(galleries).reduce((n,g)=>n+g.total,0)+' photographs; '+Object.values(pages).reduce((n,p)=>n+p,0)+' static gallery pages');
  return output;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await generateExpeditionSnapshots();
