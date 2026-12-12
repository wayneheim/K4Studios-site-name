import fs from 'node:fs';import assert from 'node:assert/strict';
const pools=JSON.parse(fs.readFileSync(process.argv[2]||'public/carouselPools.json'));
const manifest=JSON.parse(fs.readFileSync('public/image-manifest.json'));
const paths=JSON.parse(fs.readFileSync('public/imageIdMap.json'));
const ready=JSON.parse(fs.readFileSync('src/data/imageDeliveryReady.json'));
const visible=image=>image?.id&&image.id!=='i-k4studios'&&['show','normal'].includes(String(image.visibility??'').trim().toLowerCase())&&image.show!==false&&image.hidden!==true;
// Audit the current source files, including rating edits made since the last
// generated minimal gallery map. Nested theme datasets use their folder name.
const galleries=new Map();
async function getGallery(galleryPath){
 if(!galleries.has(galleryPath)){
  let file=new URL('../src/data'+galleryPath+'.mjs',import.meta.url);
  if(!fs.existsSync(file))file=new URL('../src/data'+galleryPath+'/'+galleryPath.split('/').at(-1)+'.mjs',import.meta.url);
  galleries.set(galleryPath,(await import(file.href)).galleryData);
 }
 return galleries.get(galleryPath);
}
const used=new Set();let total=0;
if(pools.openingOverride){
 const image=pools.openingOverride;
 assert.equal(image.id,'i-9BhX2Lj');
 assert.equal(image.galleryPath,'/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color');
 const source=(await getGallery(image.galleryPath))?.find(item=>item.id===image.id&&visible(item));
 assert.ok(source,'The opening override must be public in its linked gallery');
 assert.equal(image.title,source.title);
 assert.equal(image.alt,source.alt);
 assert.equal(image.description,source.description);
 assert.equal(image.rating,Number(source.rating));
 assert.equal(image.href,image.galleryPath+'/'+image.id);
 assert.ok(paths[image.id]?.includes(image.galleryPath),'The opening override must have a public landing path');
 assert.ok(manifest[image.id]?.m||manifest[image.id]?.l||ready.images[image.id]?.variants?.m,'The opening override must have a proxy image source');
 used.add(image.id);total++;
}
for(const [name,images]of Object.entries(pools.pools)){
 assert.ok(images.length,name+' must have public images');
 assert.ok(images.length<=(name==='westernCowboy'?100:50),name+' exceeds its carousel budget');
 for(const image of images){
  assert.ok(!used.has(image.id),'Duplicate carousel image '+image.id);used.add(image.id);
  const source=(await getGallery(image.galleryPath))?.find(item=>item.id===image.id&&visible(item));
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
