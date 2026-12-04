import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

async function handler() {
  const source=fs.readFileSync('netlify/edge-functions/smart-404-edge.ts','utf8')
    .replace(/^import collectionViews.*$/m,'const collectionViews = {routes:{}};')
    .replace(/^import expeditionPages.*$/m,"const expeditionPages = {'fiddlers-green-2026':5};")
    .replace(/^import expeditionRegistry.*$/m,'const expeditionRegistry = [];');
  const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
  return (await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'))).default;
}

test('staging redirects preserve the full path and query before reading any live data',async()=>{
  const run=await handler();
  for(const path of ['/Other/Expeditions/fiddlers-green-2026?page=2','/Galleries/a/b?theme=portrait']){
    const response=await run(new Request('https://k4studios.netlify.app'+path),{next:()=>{throw Error('Must redirect before continuing');}});
    assert.equal(response.status,301);
    assert.equal(response.headers.get('location'),'https://www.k4studios.com'+path);
    assert.equal(response.headers.get('cache-control'),'public, max-age=86400');
    assert.equal(response.headers.get('netlify-vary'),'query');
  }
});

test('production selects distinct saved pages, retains caching, and localhost uses Astro source',async()=>{
  const run=await handler(),calls=[],originalFetch=globalThis.fetch;
  globalThis.fetch=async url=>{
    calls.push(String(url));
    if(String(url).endsWith('/revision.json'))return Response.json({revision:'82f0a56f9e623fd2a584',pages:{'fiddlers-green-2026':5}});
    return new Response(String(url),{headers:{'content-type':'text/html'}});
  };
  try{
    const next=()=>{throw Error('Unexpected build fallback');};
    for(const [query,suffix]of [['?page=1','/fiddlers-green-2026/index.html'],['?page=2','/fiddlers-green-2026/pages/2/index.html']]){
      const response=await run(new Request('https://www.k4studios.com/Other/Expeditions/fiddlers-green-2026'+query),{next});
      assert.equal(response.status,200);
      assert.equal(response.headers.get('netlify-vary'),'query');
      assert.equal(response.headers.get('cache-control'),'public, max-age=0, s-maxage=60, must-revalidate');
      assert.ok((await response.text()).endsWith(suffix));
    }
    const before=calls.length;
    const local=await run(new Request('http://localhost:8888/Other/Expeditions/fiddlers-green-2026'),{next:async()=>new Response('Astro source')});
    assert.equal(await local.text(),'Astro source');
    assert.equal(calls.length,before);
  }finally{globalThis.fetch=originalFetch;}
});
