import test from 'node:test';import assert from 'node:assert/strict';
import {deliveryIncident,planAuthenticatedRepair,assertGraduationReady,stageReplacement,commitReplacement} from './maintenance.mjs';
const aliases=['s','m','l'].map(slot=>({path:'/img/i-test/'+slot+'.webp',imageKey:'i-test',slot,format:'webp',generation:'r5',sha256:'a'.repeat(64),bytes:100,width:400,height:300}));
const observation={url:'https://www.k4studios.com/img/i-test/m.webp?__k4delivery=existing',status:404,observedAt:'2026-12-09T23:00:00Z'};
const verified=()=>aliases.map(alias=>({...alias,width:400,height:300,bytes:100,mime:'image/webp',policyVerified:true,sourceWatermarkVerified:true}));
test('a missing image identifies ImageKey, size, format and generation, dropping arbitrary query data',()=>{
 const incident=deliveryIncident(observation,aliases);assert.equal(incident.imageKey,'i-test');assert.equal(incident.slot,'m');assert.equal(incident.format,'webp');assert.equal(incident.incidentKey,'i-test:m:webp:r5');assert.ok(!incident.path.includes('?'));
 assert.throws(()=>deliveryIncident({...observation,url:'https://evil.test/img/i-test/m.webp'},aliases),/Unapproved/);
 assert.throws(()=>deliveryIncident({...observation,url:'https://www.k4studios.com/img/i-test/xl.jpg'},aliases),/Unknown/);
});
test('untrusted visitor observations cannot start repair or inspect storage',async()=>{
 let inspected=0;await assert.rejects(planAuthenticatedRepair(deliveryIncident(observation,aliases),{administrator:false,inspect:async()=>{inspected++;}}),/Authentication/);assert.equal(inspected,0);
});
test('a ready catalog flag never prevents restoring a physically missing alias',async()=>{
 const incident=deliveryIncident(observation,aliases),plan=await planAuthenticatedRepair(incident,{administrator:true,inspect:async()=>({generation:'r5',catalogReady:true,routingHealthy:true,aliasMatches:false,sourceMatches:true})});
 assert.deepEqual(plan,{action:'restore-verified-alias',imageKey:'i-test',slot:'m',format:'webp',generation:'r5',automaticConversion:false});
});
test('routing faults are diagnosed automatically and do not regenerate good derivatives',async()=>{
 const plan=await planAuthenticatedRepair(deliveryIncident({...observation,status:502},aliases),{administrator:true,inspect:async()=>({generation:'r5',routingHealthy:false,aliasMatches:false,sourceMatches:true})});assert.equal(plan.action,'repair-delivery-configuration');assert.equal(plan.automaticConversion,false);
});
test('a missing source targets one derivative; replaced or already-restored incidents do not convert',async()=>{
 const incident=deliveryIncident(observation,aliases);
 for(const [facts,action] of [[{generation:'r5',routingHealthy:true,aliasMatches:false,sourceMatches:false},'prepare-affected-derivative'],[{generation:'r6'},'recheck-current-generation'],[{generation:'r5',routingHealthy:true,aliasMatches:true},'resolve-incident']]){
  const result=await planAuthenticatedRepair(incident,{administrator:true,inspect:async()=>facts});assert.equal(result.action,action);assert.equal(result.automaticConversion,false);
 }
});
test('Graduation fails for a missing derivative, wrong generation, MIME, hash or unverified policy',()=>{
 assert.equal(assertGraduationReady(aliases,verified()),true);
 assert.throws(()=>assertGraduationReady(aliases,verified().slice(1)),/blocked/);
 for(const patch of [{generation:'r4'},{mime:'image/jpeg'},{sha256:'b'.repeat(64)},{width:800},{bytes:101},{policyVerified:false},{sourceWatermarkVerified:false}]){const results=verified();Object.assign(results[0],patch);assert.throws(()=>assertGraduationReady(aliases,results),/blocked/);}
});
test('pending preparation preserves published state, and only verified matching-revision work commits',()=>{
 const old={published:{revision:'r4',url:'unchanged'},pending:null};const staged=stageReplacement(old,{revision:'r5',url:'unchanged'});
 assert.deepEqual(staged.published,old.published);assert.equal(old.pending,null);
 assert.throws(()=>commitReplacement(staged,'r4',aliases,verified().slice(1)),/blocked/);assert.equal(staged.published.revision,'r4');
 assert.throws(()=>commitReplacement(staged,'r3',aliases,verified()),/revision changed/);
 const committed=commitReplacement(staged,'r4',aliases,verified());assert.equal(committed.published.revision,'r5');assert.equal(committed.pending,null);
});
