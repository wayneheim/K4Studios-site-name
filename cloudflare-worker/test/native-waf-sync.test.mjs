import test from 'node:test';import assert from 'node:assert/strict';
import {nativeEmergencyBranch,validNativeIp,syncNativeWaf,NATIVE_WAF_POLICY_KEY} from '../src/images/native-waf-sync.js';
test('emergency guard validates IPs and retains the reviewed crawler bypass',()=>{
 const guard=nativeEmergencyBranch(['198.51.100.8','2001:db8::1','invalid','198.51.100.8']);
 assert.equal(validNativeIp('999.1.1.1'),null);assert.equal(validNativeIp('1.2.3.4} or true'),null);
 assert.ok(guard.includes('198.51.100.8 2001:db8::1'));assert.ok(guard.includes('cf.client.bot'));assert.ok(guard.includes('bingbot'));
 assert.ok(!nativeEmergencyBranch(['198.51.100.8'],false).includes('198.51.100.8'));
});
test('admin sync edits only its saved expression branch and reads the rules back',async()=>{
 const id='a'.repeat(32),ruleId='b'.repeat(32),old=nativeEmergencyBranch(['198.51.100.1']);
 const data=new Map([[NATIVE_WAF_POLICY_KEY,{rulesetId:id,ruleId,managedBranch:old}]]);
 const store={async get(key){return data.has(key)?{etag:key,json:async()=>data.get(key)}:null;},async put(key,value){data.set(key,JSON.parse(value));return {etag:key};},async delete(key){data.delete(key);}};
 const rules=[{id:ruleId,action:'block',enabled:true,expression:'(original) or '+old},{id:'c'.repeat(32),action:'skip',enabled:true,expression:'unchanged',action_parameters:{ruleset:'current'}}];
 let writes=0;const fetcher=async(_url,options)=>{if(options.method==='PATCH'){writes++;const patch=JSON.parse(options.body);assert.equal(patch.action,'block');assert.equal(patch.enabled,true);rules[0].expression=patch.expression;}return Response.json({success:true,result:{rules:structuredClone(rules)}});};
 const env={IMAGE_NATIVE_WAF_SYNC:'true',IMAGE_NATIVE_WAF_TOKEN:'fixture-only',IMAGE_REGISTRY:store,DB:{prepare:()=>({all:async()=>({results:[{ip_hash:'198.51.100.2'}]})})}};
 const result=await syncNativeWaf(env,{fetcher});assert.equal(result.synced,true);assert.equal(writes,1);assert.ok(rules[0].expression.startsWith('(original) or '));assert.ok(rules[0].expression.includes('198.51.100.2'));assert.equal(rules[1].expression,'unchanged');
 assert.equal((await syncNativeWaf(env,{fetcher})).synced,true);assert.equal(writes,1,'unchanged blocks do not rewrite the WAF rule');
 rules[0].expression='external change';await assert.rejects(syncNativeWaf(env,{fetcher}),/outside its managed/);assert.equal(writes,1);
 assert.equal((await syncNativeWaf({},{})).enabled,false);
});
