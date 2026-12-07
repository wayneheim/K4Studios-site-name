// Benchmark-only phase driver. This never creates or deploys a release.
import fs from 'node:fs';import {spawn} from 'node:child_process';import {buildPlan} from '../lib/build-plan.mjs';
const jobs=Number(process.argv[2]),pkg=JSON.parse(fs.readFileSync('package.json')),steps=buildPlan.filter(step=>step.id.startsWith('gen:')||step.id.startsWith('copy:')&&step.id!=='copy:redirects');
const pending=new Map(steps.map(step=>[step.id,step])),done=new Set(),running=new Map(),started=performance.now();let failure;
while(pending.size||running.size){
 if(!failure)for(const step of pending.values())if(running.size<jobs&&step.dependencies.every(id=>done.has(id))){pending.delete(step.id);running.set(step.id,new Promise(resolve=>{const child=spawn(pkg.scripts[step.id],{shell:true,windowsHide:true,stdio:'ignore'});let settled=false;const finish=code=>{if(settled)return;settled=true;if(code===0)done.add(step.id);else failure||=Error(step.id+' failed');resolve(step.id);};child.on('error',()=>finish(1));child.on('close',finish);}));}
 if(!running.size){if(pending.size&&!failure)failure=Error('Dependency cycle');break;}
 const id=await Promise.race(running.values());running.delete(id);
}
if(failure)throw failure;
if(!fs.readFileSync('src/data/pricingConfig.json').equals(fs.readFileSync('public/pricingConfig.json')))throw Error('Pricing mismatch');
console.log(JSON.stringify({seconds:(performance.now()-started)/1000,jobs,completed:done.size,expected:steps.length,phaseOnly:true}));
