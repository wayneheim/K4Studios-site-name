import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {readRegistrySnapshot} from './image-registry-snapshot.mjs';
test('unchanged ETags cause zero registry downloads; independent revisions fetch only changed images',async()=>{
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'k4-registry-test-'));
 try{
  const images=[{id:'i-a'},{id:'i-b'}],listed=new Map(images.map(i=>['registry/'+i.id+'.json',{etag:'first'}]));let reads=0;
  const options={images,listed,cacheDir:base,spacingMs:0,readPointer:async imageId=>{reads++;return {imageId,revision:reads};}};
  assert.equal((await readRegistrySnapshot(options)).reads,2);assert.equal((await readRegistrySnapshot(options)).reads,0);
  listed.set('registry/i-b.json',{etag:'second'});const changed=await readRegistrySnapshot(options);assert.equal(changed.reads,1);assert.equal(reads,3);assert.equal(changed.registry['i-a'].revision,1);
 }finally{assert.ok(path.resolve(base).startsWith(path.resolve(os.tmpdir())+path.sep+'k4-registry-test-'));await fs.rm(base,{recursive:true,force:true});}
});
