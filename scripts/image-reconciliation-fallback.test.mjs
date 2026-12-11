import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
// Node's test runner has no Astro JSON loader. Replace only the build-data
// import; execute the actual URL-selection implementation with explicit data.
const source=(await fs.readFile(new URL('../src/utils/imageDelivery.js',import.meta.url),'utf8')).replace(/^import readiness from .*?;\r?\n/,'const readiness = {};\n');
const {selectImageDeliveryUrl,imageJpegFallbackUrl}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const registry={enabled:true,images:{
 'i-test':{checksum:'a'.repeat(32),workerFallbackSizes:['m'],variants:{s:{},m:{},l:{}}}
}};
test('a verified failed-size fallback keeps its existing JPEG URL and other sizes stay WebP',()=>{
 const options={enabled:true,registry};
 const medium=selectImageDeliveryUrl('i-test','m','/img/i-test/m/title.jpg',options);
 assert.match(medium,/\/m\/title\.jpg\?/);assert.doesNotMatch(medium,/img-worker/);
 assert.equal(new URL(medium,'https://www.k4studios.com').searchParams.get('__k4format'),'jpeg');
 assert.match(selectImageDeliveryUrl('i-test','s','/img/i-test/s/title.jpg',options),/\/s\/title\.webp\?/);
});
test('browser recovery explicitly requests JPEG so native format redirects cannot loop',()=>{
 const fallback=new URL(imageJpegFallbackUrl('https://www.k4studios.com/img/i-test/m.webp?__k4delivery=old'));
 assert.equal(fallback.pathname,'/img/i-test/m.jpg');assert.equal(fallback.searchParams.get('__k4format'),'jpeg');
 assert.equal(imageJpegFallbackUrl('https://foreign.test/img/i-test/m.webp'),null);
});
test('explicit JPEG consumers and protected XL retain JPEG payload URLs',()=>{
 assert.match(selectImageDeliveryUrl('i-test','l','/img/i-test/l.jpg',{enabled:true,registry,forceJpeg:true}),/\/l\.jpg\?/);
 assert.match(selectImageDeliveryUrl('i-test','xl','/img/i-test/xl.jpg',{enabled:true,registry}),/\/xl\.jpg(?:\?|$)/);
});
