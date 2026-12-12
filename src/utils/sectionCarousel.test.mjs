import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {selectSectionCarousel} from './sectionCarousel.mjs';

const files=JSON.parse(fs.readFileSync(new URL('../data/sectionCarouselFiles.generated.json',import.meta.url)));
const wildWest='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West';
const wildData=JSON.parse(fs.readFileSync('public'+files[wildWest.toLowerCase()]));

test('Wild West includes all eight navigation galleries, including legacy-path Cowboy Portraits',()=>{
 assert.equal(wildData.galleries.length,8);
 assert.equal(wildData.galleries.filter(g=>g.path.includes('/Western-Cowboy-Portraits/')).length,2);
 assert.equal(wildData.galleries.filter(g=>g.group==='native').length,4);
});

test('Night Raid leads, all eight galleries contribute, and cowboy/Native turns alternate without repeated IDs or collection neighbors',()=>{
 for(let run=0;run<100;run++){
  const slides=selectSectionCarousel(wildData);
  assert.equal(slides.length,10);
  assert.equal(slides[0].id,'i-trZrk2w');
  assert.equal(new Set(slides.map(s=>s.id)).size,slides.length);
  assert.equal(new Set(slides.map(s=>s.galleryPath)).size,8);
  const origins=slides.map(s=>wildData.galleries.find(g=>g.path===s.galleryPath));
  assert.deepEqual(origins.map(g=>g.group),Array.from({length:10},(_,i)=>i%2?'native':'cowboy'));
  for(let i=1;i<origins.length;i++)assert.notEqual(origins[i].collection,origins[i-1].collection);
  assert.notEqual(origins.at(-1).collection,origins[0].collection);
 }
});

test('section pools use their largest gallery first and avoid duplicate IDs or neighboring Color/B&W collections when alternatives exist',()=>{
 for(const file of Object.values(files)){
  const data=JSON.parse(fs.readFileSync('public'+file));
  for(let run=0;run<10;run++){
   const slides=selectSectionCarousel(data);
   assert.ok(slides.length>0,file);
   assert.equal(new Set(slides.map(s=>s.id)).size,slides.length,file);
   const origins=slides.map(s=>data.galleries.find(g=>g.path===s.galleryPath));
   if(!data.openingOverride)assert.equal(origins[0].count,Math.max(...data.galleries.map(g=>g.count)),file);
   if(new Set(data.galleries.map(g=>g.collection)).size>1){
    for(let i=1;i<origins.length;i++)assert.notEqual(origins[i].collection,origins[i-1].collection,file);
   }
  }
 }
});

test('empty and sparse sections terminate and never repeat the same ID across galleries',()=>{
 assert.deepEqual(selectSectionCarousel({galleries:[]}),[]);
 const galleries=['a','b'].map(path=>({path,collection:path,count:1,images:[{id:'shared',href:'/public/shared'}]}));
 assert.equal(selectSectionCarousel({galleries}).length,1);
});
