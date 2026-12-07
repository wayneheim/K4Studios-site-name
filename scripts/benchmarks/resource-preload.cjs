require('./controlled-preload.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {isMainThread,threadId}=require('node:worker_threads');
const {parentPort}=require('node:worker_threads');
const workerProfiles={};
if(isMainThread){const {Worker}=require('node:worker_threads'),emit=Worker.prototype.emit,ids=new WeakMap();Worker.prototype.emit=function(event,...args){
 let id=ids.get(this);if(id===undefined&&this.threadId>0){id=this.threadId;ids.set(this,id);workerProfiles[id]={threadId:id,rendered:0,discovered:0,unserializableDynamicPaths:0};}
 const row=workerProfiles[id],message=args[0];if(row&&event==='message'){
  if(message?.type==='result')row.rendered++;
  if(message?.type==='paths'){row.discovered+=message.paths?.length||0;const routes=new Map((message.routes||[]).map(route=>{try{return [route.id,JSON.parse(route.data)];}catch{return [route.id,{}];}}));row.unserializableDynamicPaths+=(message.paths||[]).filter(item=>!item.staticPath&&!routes.get(item.routeId)?.pathname).length;}
 }return emit.call(this,event,...args);
};}
const threadCpuStart=process.threadCpuUsage?.();
const prerender={requests:0,responses:0,discovered:0,unserializable:0};
if(!isMainThread&&parentPort){const post=parentPort.postMessage.bind(parentPort);parentPort.postMessage=(message,...args)=>{if(message?.type==='result')prerender.responses++;if(message?.type==='paths'){prerender.discovered+=message.paths?.length||0;prerender.unserializable+=(message.paths||[]).filter(row=>!row.staticPath).length;}return post(message,...args);};parentPort.on('message',message=>{if(message?.type!=='discover')prerender.requests++;});}
const samples=[],start=performance.now();
function sample(){const m=process.memoryUsage(),cpu=process.cpuUsage();samples.push({atMs:Date.now(),seconds:(performance.now()-start)/1000,rss:m.rss,heapUsed:m.heapUsed,heapTotal:m.heapTotal,external:m.external,cpuUser:cpu.user,cpuSystem:cpu.system,systemFree:os.freemem()});}
sample();const timer=setInterval(sample,250);timer.unref();
process.on('exit',()=>{clearInterval(timer);sample();const file=path.join(process.env.K4_BENCH_PROCESS,process.pid+(isMainThread?'':'-thread-'+threadId)+'.json');if(fs.existsSync(file)){const report=JSON.parse(fs.readFileSync(file));const used=threadCpuStart?process.threadCpuUsage(threadCpuStart):null;fs.writeFileSync(file,JSON.stringify({...report,samples,samplingMilliseconds:250,prerender,workerProfiles,cacheProfile:globalThis.__k4CacheProfile,threadCpuSeconds:used?(used.user+used.system)/1e6:null}));}});
