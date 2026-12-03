import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {expeditionSitemapRoutes} from './lib/expedition-sitemap-routes.mjs';
const require=createRequire(import.meta.url);
const {createConverter,REGISTRY,SNAPSHOTS,LISTS,PAGES,MANIFEST}=require('../netlify/lib/expedition-converter.cjs');
const realRoot=path.resolve(import.meta.dirname,'..');
const registry=JSON.parse(fs.readFileSync(path.join(realRoot,REGISTRY),'utf8'));

test('a converted scrape is immediately recognized by shared pages, pagination, graduation links, products and checkout',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'k4-expedition-integration-'));
  t.after(()=>{assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));assert.ok(path.basename(root).startsWith('k4-expedition-integration-'));fs.rmSync(root,{recursive:true,force:true});});
  const write=(file,text)=>{fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),text);};
  const json=(file,value)=>write(file,JSON.stringify(value));
  const source='src/data/Other/Photo-Shoots/Test/Integration.mjs',href='/Galleries/Integration';
  const images=Array.from({length:27},(_,index)=>({id:'i-Test'+index,title:'Test '+index,srcM:`https://photos.smugmug.com/Other/Photo-Shoots/Integration/i-Test${index}/0/token/M/photo-M.jpg`,srcL:`https://photos.smugmug.com/Other/Photo-Shoots/Integration/i-Test${index}/0/token/L/photo-L.jpg`}));
  json(REGISTRY,[]);json(SNAPSHOTS,{galleries:{}});write(LISTS,'export default {};');write(PAGES,'export default {};');
  json(MANIFEST,{'i-Test0':['/Galleries/Existing/Color']});write(source,'export const galleryData = '+JSON.stringify([{id:'i-k4studios'},...images])+';');
  write('src/data/Galleries/Integration/landingstones.ts','export default [];');write('src/pages/Galleries/Integration.astro','---\nexport const prerender=true;\n---');
  const converter=createConverter({root});
  const input={sourceDataset:source,title:'Integration Expedition',slug:'integration-expedition',year:2025,graduationHref:href,galleryUrl:'https://wayne-heim.smugmug.com/Other/Photo-Shoots/Integration'};
  const preview=await converter.preview(input);await converter.create({...input,previewToken:preview.previewToken});
  assert.match(fs.readFileSync(path.join(root,PAGES),'utf8'),/"integration-expedition":2/);
  assert.equal(expeditionSitemapRoutes(JSON.parse(fs.readFileSync(path.join(root,REGISTRY),'utf8')))[0].loc,'https://www.k4studios.com/Other/Expeditions/integration-expedition');
  const result=await build({stdin:{contents:`export {expeditions} from './src/data/Other/Expeditions/shoots.ts'; export {getExpeditionProducts} from './src/data/commerce/catalog.js'; export {verifyCartItems} from './src/lib/commerce/server/verifyCart.js'; export {getExpeditionGraduationIndex} from './src/lib/expeditionGraduationData.js'; export {getExpeditionGallerySnapshot} from './src/lib/expeditionSnapshots.js';`,resolveDir:realRoot},bundle:true,write:false,format:'esm',platform:'node',plugins:[{
    name:'converted-fixture',setup(builder){
      builder.onLoad({filter:/Expeditions[/\\]registry\.json$/},()=>({loader:'json',contents:fs.readFileSync(path.join(root,REGISTRY),'utf8')}));
      builder.onLoad({filter:/gallerySnapshots\.generated\.json$/},()=>({loader:'json',contents:fs.readFileSync(path.join(root,SNAPSHOTS),'utf8')}));
      builder.onResolve({filter:/graduationLists\.generated\.js$/},()=>({path:path.join(root,LISTS)}));
    },
  }]});
  const shared=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
  assert.equal(shared.expeditions[0].title,input.title);assert.equal(shared.expeditions[0].refreshIntegration,'pending');
  assert.equal(shared.getExpeditionProducts(input.slug).length,5);
  assert.equal(shared.getExpeditionGallerySnapshot(input.slug,2).images.length,3);
  assert.equal(shared.getExpeditionGraduationIndex(input.slug).get('i-test0').href,href);
  const item=id=>({imageId:id,productKey:'expedition-integration-expedition-sketch-5x7-pearl',quantity:1});
  assert.throws(()=>shared.verifyCartItems([item('i-Test0')]),/has been released/);
  assert.equal(shared.verifyCartItems([item('i-Test1')])[0].expeditionSlug,input.slug);
});

test('pending listings and the Expedition index use saved build HTML without contacting the refresh service',async t=>{
  const pending={...registry[0],slug:'pending-expedition',refreshIntegration:'pending'};
  const result=await build({entryPoints:[path.join(realRoot,'netlify/edge-functions/smart-404-edge.ts')],bundle:true,write:false,platform:'node',format:'esm',plugins:[{
    name:'pending-expedition',setup(builder){builder.onLoad({filter:/Expeditions[/\\]registry\.json$/},()=>({loader:'json',contents:JSON.stringify([...registry,pending])}));},
  }]});
  const {default:edge}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
  let reads=0;t.mock.method(globalThis,'fetch',async()=>{reads++;throw Error('No refresh read allowed for a pending listing');});
  for(const pathname of ['/Other/Expeditions','/Other/Expeditions/pending-expedition','/Other/Expeditions/pending-expedition/pages/2']){
    const response=await edge(new Request('https://www.k4studios.com'+pathname),{next:async()=>new Response('physical build HTML')});
    assert.equal(await response.text(),'physical build HTML');
  }
  assert.equal(reads,0);
});
