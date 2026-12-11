import test from 'node:test';import assert from 'node:assert/strict';
import {listPhysicalObjects,comparePhysicalAssets} from './image-reconciliation.mjs';
test('R2 omitted terminal flag is accepted only for an explicitly short final page',async()=>{
 const pages=[{success:true,result:Array.from({length:1000},(_,i)=>({key:String(i)})),result_info:{is_truncated:true,cursor:'next'}},{success:true,result:[{key:'last'}]}];let calls=0;
 const r=await listPhysicalObjects({request:async suffix=>{if(calls===1)assert.match(suffix,/cursor=next/);return Response.json(pages[calls++]);}},'test','webp/');assert.equal(r.objects.length,1001);assert.equal(r.requests,2);
 await assert.rejects(listPhysicalObjects({request:async()=>Response.json({success:true,result:pages[0].result})},'test','webp/'),/pagination/);
});
test('truncated and repeated-cursor listings never masquerade as complete physical inventories',async()=>{
 const client={request:async()=>Response.json({success:true,result:[],result_info:{is_truncated:true,cursor:'same'}})};
 await assert.rejects(listPhysicalObjects(client,'test','webp/'),/incomplete/);
});
test('same-byte-length public aliases with old revision metadata are repaired',()=>{
 const expected=[{key:'img/i-test/s.webp',bytes:100,sha256:'current',publishedRevision:'r2'}];
 const object={key:expected[0].key,size:100,http_metadata:{contentType:'image/webp'},custom_metadata:{sha256:'old',revision:'r1'}};
 assert.equal(comparePhysicalAssets(expected,[object]).mismatched.length,1);
 object.custom_metadata={sha256:'current',revision:'r2'};assert.equal(comparePhysicalAssets(expected,[object]).present.length,1);
});
