import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import manifest from '../src/data/commerce/legacySketchPaths.generated.json' with { type: 'json' };
import { listLegacySketchLandingVariants } from '../src/data/commerce/legacySketchInventory.js';
import edgeManifest from '../netlify/edge-functions/_shared/legacySketchPaths.generated.js';

async function bundle(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm', define: { 'import.meta.env': '{}' } });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
}
const { default: edge } = await bundle('netlify/edge-functions/smart-404-edge.ts');
const { withSelectedMerchantOffer, buildSelectedMerchantProduct } = await bundle('src/utils/merchantVariantSchema.js');

test('edge packaging uses the exact same generated archive inventory as the static pages', () => {
  assert.deepEqual(edgeManifest, manifest);
});

test('the bridge maps every archived landing to a real image in its own gallery', () => {
  const entries = listLegacySketchLandingVariants();
  assert.equal(entries.length, 3088);
  assert.equal(new Set(entries.map(e => e.path)).size, 3088);
  assert.ok(entries.every(e => e.allImages.includes(e.image) && e.image.id === e.imageId && e.config));
});

test('retired legacy landing redirects to artwork without fetching or invoking SSR', async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = () => { throw Error('Unexpected internal SSR fetch'); };
  try {
    let forwards = 0;
    const response = await edge(new Request('https://preview.invalid' + manifest.paths[0]), { next: async () => { forwards++; return new Response('<p>saved artwork</p>'); } });
    assert.equal(forwards, 0);
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('Location'), 'https://preview.invalid'+manifest.paths[0].replace(/-sketch$/, ''));
  } finally { globalThis.fetch = previousFetch; }
});

test('retired legacy HEAD and unsupported methods never enter SSR', async () => {
  let forwards = 0;
  const context = { next: async () => { forwards++; return new Response('saved'); } };
  const url = 'https://preview.invalid' + manifest.paths[0];
  const head = await edge(new Request(url, { method: 'HEAD' }), context);
  assert.equal(head.status, 301);
  assert.equal(await head.text(), '');
  const post = await edge(new Request(url, { method: 'POST' }), context);
  assert.equal(post.status, 405);
  assert.equal(forwards, 0);
});

test('unlisted legacy paths and direct internal renderer calls cannot invoke SSR', async () => {
  const previousFetch=globalThis.fetch;
  globalThis.fetch=()=>{throw Error('Unexpected fetch');};
  const context={next:()=>{throw Error('Unexpected SSR');}};
  try {
    assert.equal((await edge(new Request('https://preview.invalid/Galleries/Test/i-unknown-sketch'),context)).status,301);
    assert.equal((await edge(new Request('https://preview.invalid/internal/merchant-sketch/Galleries/Test/i-unknown'),context)).status,410);
  } finally {globalThis.fetch=previousFetch;}
});

test('collection query filters rewrite to saved HTML and invalid themes use the empty view', async () => {
  const route='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color/all';
  const context={next:()=>{throw Error('Unexpected SSR');}};
  for(const [input,expected] of [['frontier-women','frontier-women'],['not-a-theme','__empty']]){
    const rewritten=await edge(new Request('https://preview.invalid'+route+'?theme='+input),context);
    assert.ok(rewritten instanceof URL);
    assert.equal(rewritten.pathname,route+'/themes/'+expected);
    assert.equal(rewritten.search,'');
  }
});

test('Expedition pagination rewrites to saved pages without invoking SSR', async () => {
  const context={next:()=>{throw Error('Unexpected SSR');}};
  const route='/Other/Expeditions/echoes-of-the-west-2026';
  const target=await edge(new Request('https://preview.invalid'+route+'?page=2'),context);
  assert.ok(target instanceof URL);
  assert.equal(target.pathname,route+'/pages/2');
  assert.equal(target.search,'');
});

test('selected variants replace the entry offer with one exact catalog-bound offer', () => {
  for (const [seriesKey, price] of [['sketch',25],['foundation',150],['chronicle',1100],['legend',5000],['engrained',1650]]) {
    const offer = { id:'i-test-'+seriesKey,groupId:'i-test',productKey:seriesKey+'-test',seriesKey,price,currency:'USD',size:'test size',link:'https://www.k4studios.com/Galleries/Test/i-test/print/'+seriesKey+'-test',product:{unitPrice:price,seriesLabel:seriesKey,description:'Physical print'} };
    const commerce = withSelectedMerchantOffer({ mode:'standard',schema:{'@type':'AggregateOffer',lowPrice:25,highPrice:5000} }, offer);
    assert.equal(commerce.schema['@type'], 'Offer');
    assert.equal(commerce.schema.price, price);
    assert.equal(commerce.schema.url, offer.link);
    assert.equal(commerce.schema.lowPrice, undefined);
    const product = buildSelectedMerchantProduct({ title:'Test artwork',commerce }, '/img/i-test/l.jpg');
    assert.equal(product.offers.price, price);
    assert.equal(product.sku, offer.id);
    assert.equal(product.inProductGroupWithID, offer.groupId);
  }
  assert.throws(() => withSelectedMerchantOffer({}, { productKey:'bad',link:'https://www.k4studios.com/test',price:25,product:{unitPrice:75} }), /catalog product/);
});
