import fs from 'node:fs/promises';import path from 'node:path';

export async function readRegistrySnapshot({images,listed,cacheDir,readPointer,onProgress=()=>{},spacingMs=300}) {
 await fs.mkdir(cacheDir,{recursive:true});const registry={};let next=0,reads=0,nextReadAt=0;
 async function worker(){
  while(next<images.length){
   const image=images[next++],metadata=listed.get('registry/'+image.id+'.json');if(!metadata)continue;
   const file=path.join(cacheDir,image.id+'.json');let cached;
   try{cached=JSON.parse(await fs.readFile(file,'utf8'));}catch{}
   if(cached?.etag!==metadata.etag||cached?.pointer?.imageId!==image.id){
    const at=Math.max(Date.now(),nextReadAt);nextReadAt=at+spacingMs;
    if(at>Date.now())await new Promise(resolve=>setTimeout(resolve,at-Date.now()));
    const pointer=await readPointer(image.id);reads++;
    if(!pointer||pointer.imageId!==image.id)throw Error('Registry changed during reconciliation; retry build');
    cached={etag:metadata.etag,pointer};
    const temporary=file+'.'+process.pid+'.next';await fs.writeFile(temporary,JSON.stringify(cached));await fs.rename(temporary,file);
    if(reads%100===0)onProgress(reads);
   }
   registry[image.id]=cached.pointer;
  }
 }
 await Promise.all(Array.from({length:4},worker));return {registry,reads};
}
