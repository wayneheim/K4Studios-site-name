import fs from 'node:fs';import assert from 'node:assert/strict';
import {galleryDataMap} from '../src/data/galleryMaps/MasterGalleryData.mjs';
const pools=JSON.parse(fs.readFileSync(process.argv[2]||'public/carouselPools.json'));
const manifest=JSON.parse(fs.readFileSync('public/image-manifest.json'));
const paths=JSON.parse(fs.readFileSync('public/imageIdMap.json'));
const ready=JSON.parse(fs.readFileSync('src/data/imageDeliveryReady.json'));
const visible=image=>image?.id&&image.id!=='i-k4studios'&&['show','normal'].includes(String(image.visibility??'').trim().toLowerCase())&&image.show!==false&&image.hidden!==true;
const galleries=new Map(Object.entries(galleryDataMap).map(([key,value])=>['/'+key.replace(/^\//,''),value]));
const used=new Set();let total=0;
for(const [name,images]of Object.entries(pools.pools)){
 assert.ok(images.length,name+' must have public images');
 assert.ok(images.length<=(name==='westernCowboy'?100:50),name+' exceeds its carousel budget');
 for(const image of images){
  assert.ok(!used.has(image.id),'Duplicate carousel image '+image.id);used.add(image.id);
  const source=galleries.get(image.galleryPath)?.find(item=>item.id===image.id&&visible(item));
  assert.ok(source,image.id+' must be public in its linked gallery');
  assert.ok([4,5].includes(Number(source.rating)),image.id+' must have a 4- or 5-star source rating');
  assert.equal(image.rating,Number(source.rating),image.id+' must preserve its source rating');
  assert.ok(typeof image.alt==='string'&&image.alt.trim(),image.id+' must have meaningful alt text');
  assert.equal(typeof image.title,'string',image.id+' must preserve its title field');
  assert.equal(typeof image.description,'string',image.id+' must preserve its caption field');
  assert.ok(paths[image.id]?.includes(image.galleryPath),image.id+' must have a public landing path');
  assert.ok(manifest[image.id]?.m||manifest[image.id]?.l||ready.images[image.id]?.variants?.m,image.id+' must have a proxy image source');
  assert.equal(image.href,image.galleryPath+'/'+image.id);total++;
 }
 console.log('PASS '+name+': '+images.length+' public images');
}
assert.ok(total<=500,'Carousel pool must stay within 500 images total');
console.log('PASS '+total+' carousel images have public pages and proxy sources');
