import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import sources from '../cloudflare-worker/src/expeditions/sources.generated.js';
import {renderGallery} from '../cloudflare-worker/src/expeditions/render.js';

test('remote build templates use the downloaded pages and image keys without a local snapshot', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'k4-remote-expedition-'));
  t.after(()=>{assert.equal(path.dirname(root),os.tmpdir());assert.ok(path.basename(root).startsWith('k4-remote-expedition-'));fs.rmSync(root,{recursive:true,force:true});});
  const stage=path.join(root,'download'),origin='https://6b122e6af77c67d95da74245--k4studios.netlify.app';
  const write=(relative,html)=>{const filename=path.join(stage,'dist',relative);fs.mkdirSync(path.dirname(filename),{recursive:true});fs.writeFileSync(filename,html);};
  const pager=position=>`<nav class="pagination-region-${position}"><a aria-label="Previous gallery page">Previous</a><div class="page-numbers"><a class="page-number current">1</a></div><a aria-label="Next gallery page">Next</a></nav>`;
  const page=(slug,seed)=>`<!doctype html><head><link rel="stylesheet" href="/_astro/gallery.css"></head><body>
    <div class="api-status">Showing images 1–24 of 48 from this gallery</div>${pager('top')}
    <section class="image-grid" data-expedition-slug="${slug}" data-astro-cid-fixture>
      <article class="image-card" data-astro-cid-fixture><button data-lightbox-open data-image-id="${seed}" data-large-src="old.jpg" aria-label="Image 48">
        <span class="image-frame" data-astro-cid-fixture><img src="old.jpg" width="10" height="20" alt="Image 48"></span>
      </button><div class="image-meta"><span>Image 48</span><span>i-${seed}</span></div></article>
    </section>${pager('bottom')}
    <astro-island component-url="/_astro/ExpeditionLikeButton.js" renderer-url="/_astro/client.js" props="old-${seed}"></astro-island>
    </body>`;
  for(const [index,source]of sources.entries()){
    write(`Other/Expeditions/${source.slug}/index.html`,page(source.slug,`DifferentBuildKey${index}`));
    if(index===0)write(`Other/Expeditions/${source.slug}/pages/2/index.html`,page(source.slug,'SecondPageBuildKey'));
  }
  write('Other/Expeditions/index.html','<!doctype html><head></head><body>'+sources.map(source=>`<a class="shoot-card"><img src="old.jpg" alt="${source.title}"></a>`).join('')+'</body>');
  execFileSync(process.execPath,[path.resolve('scripts/compile-expedition-refresh-templates.mjs'),stage,'--asset-origin='+origin],{
    cwd:root,env:{...process.env,DEPLOY_URL:''},stdio:['ignore','pipe','pipe'],
  });
  const compiled=JSON.parse(fs.readFileSync(path.join(root,'tmp/function-budget-remainder/expedition-templates.json'),'utf8'));
  assert.deepEqual(Object.keys(compiled.galleries[sources[0].slug].pages),['1','2']);
  assert.deepEqual(Object.keys(compiled.galleries[sources[1].slug].pages),['1']);
  const template=compiled.galleries[sources[0].slug];
  assert.ok(template.pages[1].card.includes('data-astro-cid-fixture'));
  assert.ok(template.pages[1].html.includes(origin+'/_astro/gallery.css'));
  const html=renderGallery(template,{...sources[0],images:[{key:'FreshPublicImage',thumbnailUrl:'https://photos.smugmug.com/photo-M.jpg',srcL:'https://photos.smugmug.com/photo-L.jpg',width:10,height:20}]},1,'fixture-revision');
  assert.ok(html.includes('data-image-id="FreshPublicImage"'));
  assert.ok(html.includes('i-FreshPublicImage'));
  assert.ok(!html.includes('DifferentBuildKey0'));
  assert.ok(!html.includes('{{'));
  // Refuse to republish older build HTML that puts selectable IDs in a button.
  write(`Other/Expeditions/${sources[0].slug}/index.html`,
    page(sources[0].slug,'OldBuildKey').replace('</button><div class="image-meta">','<div class="image-meta">').replace('</div></article>','</div></button></article>'));
  assert.throws(()=>execFileSync(process.execPath,[path.resolve('scripts/compile-expedition-refresh-templates.mjs'),stage,'--asset-origin='+origin],{
    cwd:root,env:{...process.env,DEPLOY_URL:''},stdio:['ignore','pipe','pipe'],
  }),error=>/Image numbers and IDs must be outside the image button/.test(error.stderr.toString()));
});
