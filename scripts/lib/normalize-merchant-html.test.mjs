import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeMerchantHTML} from './normalize-merchant-html.mjs';
import {normalizeMerchantFiles} from './normalize-merchant-files.mjs';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
test('preflight preserves original parser results across escaped URLs, attributes, scripts and templates',()=>{
 const routing={mode:'shared',enabled:true,canonicalById:{'i-One':'/Galleries/Canonical/i-One'},defaultPrintById:{}};
 const old='/Galleries/Alias/i-One',cases=[
  `<a href="${old}?utm_source=x&amp;gclid=y">Art</a>`,
  `<a href='${old}/print/sketch-5x7-pearl#cart'>Art</a>`,
  `<a href=&#47;Galleries&#47;Alias&#47;i-One>Art</a>`,
  `<script type="application/ld+json">${JSON.stringify({url:old}).replaceAll('/','\\/')}</script>`,
  `<script type="application/ld+json">{"url":"\\u002fGalleries/Alias/i-One"}</script>`,
  `<script>const x='<a href="${old}">fake</a>';</script>`,
  `<template><a href="${old}">Template content</a></template>`,
  '<script type="application/ld+json">invalid</script>',
  '<a href="https://elsewhere.test/Galleries/Alias/i-One">External</a>',
 ];
 for(const html of cases)assert.equal(normalizeMerchantHTML(html,routing).html,normalizeMerchantHTML(html,routing,{force:true}).html,html);
});
test('shared artwork links stay in their collection while Merchant links stay canonical', () => {
  const facingHistory = '/Galleries/Painterly-Fine-Art-Photography/Facing-History';
  const portrait = `${facingHistory}/Western-Cowboy-Portraits/Color/i-8BbMZjs`;
  const narrative = `${facingHistory}/Wild-West/Western-Narratives/Color/i-8BbMZjs`;
  const routing = { mode: 'shared', enabled: true, canonicalById: { 'i-8BbMZjs': narrative }, defaultPrintById: {} };

  for (const chapter of [portrait, narrative]) {
    const collectionLinks = `<a data-gallery-artwork-path href="${chapter}">Minding the Herd</a>`
      + `<a href="${chapter}#collector-notes" data-gallery-artwork-path="">Collector notes</a>`;
    const merchantLink = '<a href="' + portrait + '/print/sketch-5x7-pearl">Print</a>';
    const canonicalPrintLink = `<a href="${narrative}?print=sketch-5x7-pearl">Print</a>`;
    assert.equal(normalizeMerchantHTML(collectionLinks + merchantLink, routing).html, collectionLinks + canonicalPrintLink);
  }
});

test('threaded HTML normalization is byte-identical to one-thread output',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'k4-html-workers-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const routing={mode:'shared',enabled:true,canonicalById:{'i-One':'/Galleries/Canonical/i-One'},defaultPrintById:{}};
 const a=[],b=[];for(let index=0;index<64;index++) {
  const html=`<title>${index}</title><a href="/Galleries/Alias/i-One/print/sketch-5x7-pearl?utm_source=g&amp;gclid=x">Art</a><script type="application/ld+json">{"url":"/Galleries/Alias/i-One"}</script>`;
  const first=path.join(dir,'single-'+index+'.html'),second=path.join(dir,'threaded-'+index+'.html');a.push(first);b.push(second);await writeFile(first,html);await writeFile(second,html);
 }
 const single=await normalizeMerchantFiles(a,routing,{workers:1}),threaded=await normalizeMerchantFiles(b,routing,{workers:4});
 assert.deepEqual({...threaded,workers:1},single);
 for(let index=0;index<a.length;index++)assert.equal(await readFile(b[index],'utf8'),await readFile(a[index],'utf8'));
});
