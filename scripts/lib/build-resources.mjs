import os from 'node:os';
import fs from 'node:fs';
const MiB=1024*1024;
const positive=value=>Number.isFinite(Number(value))&&Number(value)>0?Number(value):null;
function readNumber(file){try{return positive(fs.readFileSync(file,'utf8').trim());}catch{return null;}}
export function chooseBuildResources({cpus,memoryMiB,availableMiB=memoryMiB,env={}}) {
 const cores=Math.max(1,Math.floor(cpus)),memory=Math.max(512,Math.floor(memoryMiB));
 const usable=Math.max(512,Math.min(memory*.75,availableMiB*.8));
 const override=(name,fallback,max)=>{
  if(env[name]===undefined||env[name]==='')return Math.max(1,Math.min(max,Math.floor(fallback)));
  const value=Number(env[name]);if(!Number.isInteger(value)||value<1||value>max)throw Error(name+' must be 1–'+max);return value;
 };
 const heapOverride=env.NODE_OPTIONS?.match(/--max[-_]old[-_]space[-_]size(?:=|\s+)(\d+)/)?.[1];
 return {cpuLimit:cores,memoryLimitMiB:memory,availableMiB:Math.floor(availableMiB),
  heapMiB:heapOverride?Number(heapOverride):Math.max(1024,Math.min(8192,Math.floor(usable*.85))),
  generatorJobs:override('K4_BUILD_JOBS',Math.min(4,cores,usable/1024),32),
  htmlWorkers:override('K4_HTML_WORKERS',Math.min(4,cores,usable/512),32),
  astroConcurrency:override('ASTRO_BUILD_CONCURRENCY',Math.min(8,cores,usable/512),64),
  uvThreads:override('UV_THREADPOOL_SIZE',Math.min(16,Math.max(4,cores)),128),
  heapExplicit:Boolean(heapOverride)};
}
export function detectBuildResources(env=process.env) {
 let cpus=os.availableParallelism?.()||os.cpus().length;
 let memory=os.totalmem();const constrained=process.constrainedMemory?.();if(constrained>0)memory=Math.min(memory,constrained);
 // Respect Linux build-container limits even when /proc reports host resources.
 for(const file of ['/sys/fs/cgroup/memory.max','/sys/fs/cgroup/memory/memory.limit_in_bytes']){const value=readNumber(file);if(value)memory=Math.min(memory,value);}
 try {const [quota,period]=fs.readFileSync('/sys/fs/cgroup/cpu.max','utf8').trim().split(/\s+/);if(positive(quota)&&positive(period))cpus=Math.min(cpus,Number(quota)/Number(period));}catch{}
 const quota=readNumber('/sys/fs/cgroup/cpu/cpu.cfs_quota_us'),period=readNumber('/sys/fs/cgroup/cpu/cpu.cfs_period_us');if(quota&&period)cpus=Math.min(cpus,quota/period);
 const available=Math.min(memory,os.freemem(),process.availableMemory?.()||Infinity);
 return chooseBuildResources({cpus,memoryMiB:memory/MiB,availableMiB:available/MiB,env});
}
export function buildEnvironment(env=process.env) {
 const profile=detectBuildResources(env);
 return {profile,env:{...env,NODE_OPTIONS:profile.heapExplicit?env.NODE_OPTIONS:[env.NODE_OPTIONS,'--max-old-space-size='+profile.heapMiB].filter(Boolean).join(' '),
  K4_BUILD_JOBS:String(profile.generatorJobs),K4_HTML_WORKERS:String(profile.htmlWorkers),ASTRO_BUILD_CONCURRENCY:String(profile.astroConcurrency),UV_THREADPOOL_SIZE:String(profile.uvThreads)}};
}
