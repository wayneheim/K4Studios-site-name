import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {refreshImageEligibility} from './lib/image-eligibility.mjs';
test('build metadata tracks new named imports in one process without activation or acquisition',async()=>{
 const prefix=path.join(os.tmpdir(),'k4-image-eligibility-'),root=fs.mkdtempSync(prefix);
 try{
  fs.mkdirSync(path.join(root,'src/data/galleryMaps'),{recursive:true});fs.mkdirSync(path.join(root,'public'));
  const master=path.join(root,'src/data/galleryMaps/MasterGalleryData.mjs'),ready=path.join(root,'src/data/imageDeliveryReady.json');
  const manifest=Object.fromEntries(['i-one','i-two','i-archive'].map(id=>[id,{s:`https://photos.smugmug.com/Example/${id}/S/photo.jpg`,m:`https://photos.smugmug.com/Example/${id}/M/photo.jpg`,l:`https://photos.smugmug.com/Example/${id}/L/photo.jpg`,xl:`https://photos.smugmug.com/Example/${id}/XL/photo.jpg`}]));
  fs.writeFileSync(path.join(root,'public/image-manifest.json'),JSON.stringify(manifest));
  const writeMaster=ids=>fs.writeFileSync(master,'export const galleryDataMap = '+JSON.stringify({'/Galleries/Example':ids.map(id=>({id,visibility:'show'})),'/Other/Archive':[{id:'i-archive',visibility:'show'}]})+';');
  writeMaster(['i-one']);fs.writeFileSync(ready,JSON.stringify({enabled:false,acquisitionEnabled:false,images:{'i-one':{checksum:'verified'}}}));
  assert.equal((await refreshImageEligibility(root)).images,1);
  assert.equal((await refreshImageEligibility(root)).changed,false);
  writeMaster(['i-one','i-two']);const future=new Date(Date.now()+2000);fs.utimesSync(master,future,future);
  assert.equal((await refreshImageEligibility(root)).images,2);
  const output=JSON.parse(fs.readFileSync(ready));assert.equal(output.enabled,false);assert.equal(output.acquisitionEnabled,false);assert.deepEqual(output.images,{'i-one':{checksum:'verified'}});
  assert.deepEqual(Object.keys(output.eligibleImages),['i-one','i-two']);assert.equal(fs.existsSync(path.join(root,'tmp/image-migration')),false);
 }finally{assert.ok(path.resolve(root).startsWith(path.resolve(prefix)));fs.rmSync(root,{recursive:true,force:true});}
});

test('eligibility reads current leaf imports when the aggregate gallery snapshot is older',async()=>{
 const prefix=path.join(os.tmpdir(),'k4-leaf-eligibility-'),root=fs.mkdtempSync(prefix);
 try{
  fs.mkdirSync(path.join(root,'src/data/galleryMaps'),{recursive:true});fs.mkdirSync(path.join(root,'src/data/Galleries'),{recursive:true});fs.mkdirSync(path.join(root,'public'));
  fs.writeFileSync(path.join(root,'src/data/galleryMaps/MasterGalleryData.mjs'),'export const galleryDataMap = {"/Galleries/Example":[{"id":"i-one","visibility":"show"}]};');
  fs.writeFileSync(path.join(root,'src/data/Galleries/Example.mjs'),'export const galleryData = [{"id":"i-one","visibility":"show"},{"id":"i-new","visibility":"normal"},{"id":"i-hidden","visibility":"hidden"}];');
  const manifest=Object.fromEntries(['i-one','i-new','i-hidden'].map(id=>[id,Object.fromEntries(['s','m','l','xl'].map(slot=>[slot,`https://photos.smugmug.com/Example/${id}/${slot.toUpperCase()}/photo.jpg`]))]));
  fs.writeFileSync(path.join(root,'public/image-manifest.json'),JSON.stringify(manifest));
  fs.writeFileSync(path.join(root,'src/data/imageDeliveryReady.json'),JSON.stringify({enabled:true,acquisitionEnabled:true,images:{}}));
  assert.equal((await refreshImageEligibility(root)).images,2);
  const output=JSON.parse(fs.readFileSync(path.join(root,'src/data/imageDeliveryReady.json')));
  assert.deepEqual(Object.keys(output.eligibleImages),['i-one','i-new']);assert.equal(output.acquisitionEnabled,true);
 }finally{assert.ok(path.resolve(root).startsWith(path.resolve(prefix)));fs.rmSync(root,{recursive:true,force:true});}
});
