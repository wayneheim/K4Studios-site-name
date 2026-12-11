import test from 'node:test';import assert from 'node:assert/strict';
import {reconcileImageBuild} from './reconcile-image-build.mjs';
const assets=Object.fromEntries(['s','m','l','xl','x2'].map(size=>[size,{key:'test/'+size+(size.length===1?'.webp':'.jpg'),bytes:100,contentType:size.length===1?'image/webp':'image/jpeg'}]));
const fixture=()=>({images:[{id:'i-test'}],registry:{'i-test':{active:{assets}}},objects:Object.values(assets).map(a=>({key:a.key,size:a.bytes,http_metadata:{contentType:a.contentType}})),persist:async()=>{},heal:async()=>{throw Error('Must not run');},verify:async()=>false,workerFallback:async()=>({verified:false})});
test('complete physical inventory invokes neither healer, verifier nor source fallback',async()=>{
 const f=fixture();f.verify=f.workerFallback=async()=>{throw Error('Unexpected operation');};const r=await reconcileImageBuild(f);assert.equal(r.missingBefore,0);assert.equal(r.repaired,0);
});
test('pre-repair gaps are persisted before targeted healing, and repaired bytes are verified',async()=>{
 const f=fixture(),order=[];f.objects=f.objects.filter(o=>!o.key.endsWith('m.webp'));f.persist=async r=>order.push(r.phase);
 f.heal=async request=>{assert.deepEqual(request,{imageKey:'i-test',slots:['m']});order.push('heal');};f.verify=async()=>{order.push('verify');return true;};
 const r=await reconcileImageBuild(f);assert.equal(r.repaired,1);assert.deepEqual(order,['before-repair','heal','verify','after-repair']);
});
test('failure requires a verified fallback and records an explicit per-size warning',async()=>{
 const f=fixture();f.objects=f.objects.slice(1);f.workerFallback=async()=>({verified:true});const r=await reconcileImageBuild(f);assert.deepEqual(r.fallbackSlots,{'i-test':['s']});assert.equal(r.warnings.length,1);
 f.workerFallback=async()=>({verified:false});await assert.rejects(reconcileImageBuild(f),/Publication blocked.*i-test\/s/);
});
test('stale listing cannot count a healer success as a verified repair',async()=>{
 const f=fixture();f.objects=f.objects.slice(1);f.heal=async()=>({state:'ready'});await assert.rejects(reconcileImageBuild(f),/Publication blocked/);
});
test('Expedition records cannot enter reconciliation or call any storage/healer adapter',async()=>{
 const f=fixture();f.images[0].galleries=['Other/Expeditions/Test'];f.persist=async()=>{throw Error('Must not persist');};await assert.rejects(reconcileImageBuild(f),/Expedition reconciliation is forbidden/);
});
