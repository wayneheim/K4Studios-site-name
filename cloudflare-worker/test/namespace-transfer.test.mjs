import test from 'node:test';import assert from 'node:assert/strict';import sharp from 'sharp';
import {namespaceTransfer} from '../src/images/namespace-transfer.js';import {webpDimensions} from '../src/images/webp-dimensions.js';
import {sha256} from '../src/images/cloud/generation.js';
const encode=async options=>sharp({create:{width:113,height:79,channels:options.alpha?4:3,background:options.alpha?'#98765480':'#987654'}}).webp(options).toBuffer();
test('WebP dimensions cover lossy, lossless and alpha containers without converting bytes',async()=>{
 for(const options of [{quality:60},{lossless:true},{alpha:true,quality:50}])assert.deepEqual(webpDimensions(await encode(options)),{width:113,height:79});
 assert.throws(()=>webpDimensions(new Uint8Array([1,2,3])),/container/);
 const bytes=await encode({quality:50});assert.throws(()=>webpDimensions(bytes.subarray(0,bytes.length-1)),/container/);
});
async function fixture(){
 const data=new Map(),source=new Map();let sequence=0;
 const bucket=map=>({async get(key){const a=map.get(key);return a?{...a,arrayBuffer:async()=>a.bytes,json:async()=>JSON.parse(Buffer.from(a.bytes))}:null;},async head(key){return map.get(key)||null;},async put(key,value,options={}){map.set(key,{bytes:Buffer.from(value),size:Buffer.byteLength(value),etag:String(++sequence),...options});}});
 const sourceBucket=bucket(source),destination=bucket(data),checksum='1'.repeat(32),assets={};
 const bytes=await encode({quality:60});
 for(const size of ['s','m','l','xl','x2'])assets[size]={key:`${size.length===1?'webp':'display'}/i-test/${checksum}/webp-s60-m50-l75-v2/${size}/test.${size.length===1?'webp':'jpg'}`,bytes:bytes.length,width:113,height:79,sha256:await sha256(bytes),watermarked:false};
 for(const size of ['s','m','l'])await sourceBucket.put(assets[size].key,bytes,{httpMetadata:{contentType:'image/webp'}});
 const pointer={imageId:'i-test',galleries:['Galleries/Test'],source:{checksum,serial:1},active:{checksum,serial:1,profile:'webp-s60-m50-l75-v2',assets}};
 await sourceBucket.put('registry/i-test.json',JSON.stringify(pointer));
 const env={IMAGE_STAGE_TOKEN:'fixture',PUBLIC_NAMESPACE_COPY_ENABLED:'true',IMAGE_REGISTRY:sourceBucket,PUBLIC_DISPLAY:destination};
 const call=(path,images=[{imageKey:'i-test',checksum,serial:1}],auth=true)=>namespaceTransfer(new Request('https://stage.invalid'+path,{method:'POST',headers:{Authorization:auth?'Bearer fixture':'invalid'},body:JSON.stringify({images})}),env,new Set(['i-test']));
 return {data,source,call,pointer,sourceBucket,assets,env};
}
test('copy and independent verification preserve exact bytes, dimensions, metadata and source records',async()=>{
 const f=await fixture(),before=new Map([...f.source].map(([k,v])=>[k,v.etag]));
 const result=await(await f.call('/__namespace-copy')).json();assert.equal(result.results.length,3);assert.ok(result.results.every(r=>r.copied));assert.deepEqual([...f.data.keys()],['img/i-test/s.webp','img/i-test/m.webp','img/i-test/l.webp']);
 assert.deepEqual(new Map([...f.source].map(([k,v])=>[k,v.etag])),before);
 const verify=await(await f.call('/__namespace-verify')).json();assert.ok(verify.results.every(r=>!r.copied&&r.width===113&&r.height===79));
 assert.equal((await(await f.call('/__namespace-copy')).json()).results.filter(r=>r.copied).length,0,'resume reuses correct existing copies');
});
test('fixed scope, authentication, revision and Expedition guards prevent unintended copying',async()=>{
 const f=await fixture();assert.equal((await f.call('/__namespace-copy',undefined,false)).status,401);
 assert.equal((await f.call('/__namespace-copy',[{imageKey:'i-other'}])).status,403);
 assert.equal((await f.call('/__namespace-copy',[{imageKey:'i-test',checksum:'2'.repeat(32),serial:1}])).status,409);
 f.pointer.galleries=['Other/Expeditions/Test'];await f.sourceBucket.put('registry/i-test.json',JSON.stringify(f.pointer));assert.equal((await f.call('/__namespace-copy')).status,409);assert.equal(f.data.size,0);
});
test('independent verification detects body corruption despite unchanged ready metadata',async()=>{
 const f=await fixture();await f.call('/__namespace-copy');f.data.get('img/i-test/m.webp').bytes=Buffer.from('corrupt');await assert.rejects(f.call('/__namespace-verify'),/hash or byte/);
});
