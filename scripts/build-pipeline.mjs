import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {buildPlan} from './lib/build-plan.mjs';
import {buildEnvironment} from './lib/build-resources.mjs';
import {sealImageImportRelease} from './lib/image-import-build.mjs';
export async function runBuildPipeline({jobs}={}) {
 const resources=buildEnvironment(jobs===undefined?process.env:{...process.env,K4_BUILD_JOBS:String(jobs)});jobs=resources.profile.generatorJobs;
 const root=process.cwd(),pkg=JSON.parse(fs.readFileSync('package.json')),started=performance.now();
 const report={runId:crypto.randomUUID(),startedAt:new Date().toISOString(),jobs,resources:resources.profile,logicalCpus:os.cpus().length,steps:[],status:'running',productionDeployed:false};
 const reportFile=path.join(root,'.netlify/build-pipeline.json');fs.mkdirSync(path.dirname(reportFile),{recursive:true});
 const pending=new Map(buildPlan.map(step=>[step.id,step])),running=new Map(),done=new Set();let failure;
 const ids=new Set(buildPlan.map(step=>step.id));
 for(const step of buildPlan){if(!pkg.scripts[step.id])throw Error('Missing build stage '+step.id);for(const dep of step.dependencies)if(!ids.has(dep))throw Error('Unknown dependency '+dep);}
 const env={...resources.env,K4_BUILD_RUN_ID:report.runId};
 console.log('[pipeline] RESOURCES '+JSON.stringify(resources.profile));
 const persist=()=>fs.writeFileSync(reportFile,JSON.stringify({...report,seconds:(performance.now()-started)/1000},null,2)+'\n');
 persist();
 function start(step) {
  pending.delete(step.id);const at=performance.now(),row={id:step.id,dependencies:step.dependencies,command:pkg.scripts[step.id],startedSeconds:(at-started)/1000};report.steps.push(row);
  console.log('[pipeline] START '+step.id);
  const task=new Promise(resolve=>{
   const child=spawn(row.command,{cwd:root,env,shell:true,windowsHide:true,stdio:'inherit'});
   let settled=false;function finish(code,error){if(settled)return;settled=true;row.seconds=(performance.now()-at)/1000;row.exitCode=code;row.error=error?.message;
    if(code===0)done.add(step.id);else failure||=Error('Build stage failed: '+step.id+(error?' ('+error.message+')':''));
    console.log('[pipeline] '+(code===0?'PASS ':'FAIL ')+step.id+' '+row.seconds.toFixed(2)+'s');persist();resolve(step.id);}
   child.on('error',error=>finish(1,error));child.on('close',code=>finish(code??1));
  });running.set(step.id,task);
 }
 while(pending.size||running.size) {
  if(!failure)for(const step of pending.values())if(running.size<jobs&&step.dependencies.every(id=>done.has(id)))start(step);
  if(!running.size){if(pending.size&&!failure)failure=Error('Build graph has a dependency cycle');break;}
  const id=await Promise.race(running.values());running.delete(id);
 }
 // All in-flight children have settled before failure is returned. Never run
 // a deploy here; errors cannot leave a background generator changing output.
 if(!failure) {
  const source=fs.readFileSync('src/data/pricingConfig.json'),published=fs.readFileSync('public/pricingConfig.json');
  if(!source.equals(published))failure=Error('Source/public pricing mismatch after complete build');
 }
 report.status=failure?'failed':'passed';report.completedAt=new Date().toISOString();
 report.completedStages=done.size;report.expectedStages=buildPlan.length;
 report.feedSha256=crypto.createHash('sha256').update(fs.readFileSync('public/google-merchant-feed.xml')).digest('hex');persist();
 if(failure)throw failure;
 try{await sealImageImportRelease(root,report);}catch(error){report.status='failed';persist();throw error;}
 console.log('[pipeline] COMPLETE '+((performance.now()-started)/1000).toFixed(2)+'s; all '+buildPlan.length+' stages and pricing guard passed.');return report;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 const value=process.argv.find(arg=>arg.startsWith('--jobs='))?.slice(7),jobs=process.argv.includes('--serial')?1:value?Number(value):undefined;
 runBuildPipeline({jobs}).catch(error=>{console.error(error.message);process.exitCode=1;});
}
