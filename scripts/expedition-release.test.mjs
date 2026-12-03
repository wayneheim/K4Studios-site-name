import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createExpeditionReleaseIndex, releasedImage} from '../src/utils/expeditionRelease.mjs';
import {loadExpeditionReleases} from '../src/lib/expeditionReleases.js';

const href='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West';
const graduated={'i-Released1':'2026-12-01'};

test('only the scrape graduation list qualifies images and links to the collection landing page',()=>{
  const index=createExpeditionReleaseIndex(graduated,href);
  assert.deepEqual(releasedImage(index,'released1'),{imageId:'i-Released1',date:'2026-12-01',href});
  assert.equal(releasedImage(index,'i-Pending1'),null);
  assert.equal(releasedImage(index,'i-Archived1'),null);
  assert.equal(releasedImage(index,'i-k4studios'),null);
  assert.equal(releasedImage(index,'i-New1'),null);
  assert.equal(releasedImage(index,'i-Engrained1'),null);
  assert.equal(createExpeditionReleaseIndex({},href).size,0);
});

test('malformed graduation entries and external or unrelated collection links fail closed',()=>{
  const bad=['https://example.com/Galleries/Test','//example.com/Galleries/Test','/Galleries/../Other/Archive','/Galleries/%2e%2e/Other/Archive','/Galleries/Test?target=bad','/Galleries/Test#fragment','/Galleries\\Test','/Other/Expeditions/Test'];
  for(const path of bad)assert.throws(()=>createExpeditionReleaseIndex(graduated,path),/Invalid/);
  for(const data of [null,[],{'i-k4studios':'2026-12-01'},{'i-Bad':'2026-02-30'},{'i-Bad':null}])
    assert.throws(()=>createExpeditionReleaseIndex(data,href),/Invalid/);
});

test('browser lookup reads one physical file per Expedition and retries failed reads without function calls',async t=>{
  const calls=[];
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(url);
    if(calls.length===1)return new Response('temporary failure',{status:503});
    return new Response(JSON.stringify({graduated:url.includes('fiddlers')?graduated:{},href}));
  });
  const slug='fiddlers-green-2026';
  await assert.rejects(()=>loadExpeditionReleases(slug),/unavailable/);
  const [first,second]=await Promise.all([loadExpeditionReleases(slug),loadExpeditionReleases(slug)]);
  assert.equal(first,second);assert.equal(calls.length,2);
  assert.deepEqual(calls,[`/expedition-graduations/${slug}.json`,`/expedition-graduations/${slug}.json`]);
  const other=await loadExpeditionReleases('obv-wild-west-2026');
  assert.equal(releasedImage(other,'i-Released1'),null);
  assert.equal(other.size,0);
  await assert.rejects(()=>loadExpeditionReleases('../bad'),/Unknown/);
  assert.equal(calls.length,3);
});

test('checkout uses the same per-Expedition graduation files while allowing ordinary images',async()=>{
  const built=await build({entryPoints:['src/lib/commerce/server/verifyCart.js'],bundle:true,write:false,platform:'node',format:'esm',plugins:[{
    name:'release-fixture',setup(builder){
      builder.onLoad({filter:/\.graduated\.json$/},args=>({loader:'json',contents:JSON.stringify(args.path.includes('Fiddlers')?graduated:{})}));
      builder.onLoad({filter:/imageIdMap\.json$/},()=>({loader:'json',contents:JSON.stringify({'i-Pending1':[href]})}));
    },
  }]});
  const {verifyCartItems}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
  const item=(imageId,slug='fiddlers-green-2026')=>({imageId,productKey:`expedition-${slug}-sketch-5x7-pearl`,quantity:1});
  assert.throws(()=>verifyCartItems([item('i-Released1')]),/has been released/);
  assert.equal(verifyCartItems([item('i-Released1','obv-wild-west-2026')])[0].imageId,'i-Released1');
  for(const id of ['i-Pending1','i-Archived1','i-New1'])assert.equal(verifyCartItems([item(id)])[0].imageId,id);
});
