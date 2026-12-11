import test from 'node:test';import assert from 'node:assert/strict';
import {auditNativeDisplay} from '../src/images/native-audit.js';
const catalog={galleries:['Galleries/Test'],images:{'i-first':[0],'i-second':[0]}};
test('administrative physical inventory names the exact missing artwork and derivative across pages',async()=>{
 const objects=['img/i-first/s.webp','img/i-first/m.webp','img/i-first/l.webp','img/i-second/s.webp','img/i-second/m.webp'].map(key=>({key,size:100,httpMetadata:{contentType:'image/webp'}}));
 let pages=0;const bucket={async list(options){pages++;assert.equal(options.prefix,'img/');return pages===1?{objects:objects.slice(0,3),truncated:true,cursor:'second'}:{objects:objects.slice(3),truncated:false};}};
 const audit=await auditNativeDisplay(bucket,catalog);assert.equal(audit.expected,6);assert.equal(audit.present,5);assert.equal(audit.listPages,2);
 assert.deepEqual(audit.missing.map(i=>({id:i.imageId,slots:i.slots})),[{id:'i-second',slots:['l']}]);
});
test('a healthy physical catalog has no repair and incomplete pagination cannot report success',async()=>{
 const objects=Object.keys(catalog.images).flatMap(id=>['s','m','l'].map(size=>({key:`img/${id}/${size}.webp`,size:100,httpMetadata:{contentType:'image/webp'}})));
 assert.equal((await auditNativeDisplay({list:async()=>({objects,truncated:false})},catalog)).missingImages,0);
 await assert.rejects(auditNativeDisplay({list:async()=>({objects:[],truncated:true,cursor:'same'})},catalog),/pagination/);
 await assert.rejects(auditNativeDisplay({list:async()=>({objects:[],truncated:false})},{galleries:['Other/Expeditions/Test'],images:{'i-first':[0]}}),/permanent/);
});
