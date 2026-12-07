const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {isMainThread,threadId}=require('node:worker_threads');
const started = performance.now(), cpu = process.cpuUsage();
const ActualDate = Date;
globalThis.Date = class extends ActualDate {
  constructor(...args) { super(...(args.length ? args : [process.env.K4_BENCH_TIME])); }
};
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.hostname === 'telemetry.astro.build') return new Response(null,{status:204});
  if (!url.hostname.endsWith('smugmug.com')) throw Error('Controlled benchmark blocks external host: '+url.hostname);
  const key = crypto.createHash('sha256').update(url.href).digest('hex');
  const file = path.join(process.env.K4_BENCH_NETWORK, key+'.json');
  if (process.env.K4_BENCH_RECORD !== '1') {
    if (!fs.existsSync(file)) throw Error('Missing frozen build response; refusing a live benchmark request.');
    const saved = JSON.parse(fs.readFileSync(file));
    return new Response(Buffer.from(saved.body,'base64'),{status:saved.status,headers:{'content-type':saved.contentType}});
  }
  const response = await nativeFetch(input,options), body = Buffer.from(await response.arrayBuffer());
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify({status:response.status,contentType:response.headers.get('content-type'),body:body.toString('base64')}));
  return new Response(body,{status:response.status,headers:{'content-type':response.headers.get('content-type')}});
};
process.on('exit', code => {
  const used=process.cpuUsage(cpu),usage=process.resourceUsage();
  fs.mkdirSync(process.env.K4_BENCH_PROCESS,{recursive:true});
  fs.writeFileSync(path.join(process.env.K4_BENCH_PROCESS,process.pid+(isMainThread?'':'-thread-'+threadId)+'.json'),JSON.stringify({
    isMainThread,threadId,nodeVersion:process.version,
    script:process.argv[1],pid:process.pid,parent:process.ppid,code,
    seconds:(performance.now()-started)/1000,cpuSeconds:(used.user+used.system)/1e6,maxRssMiB:usage.maxRSS/1024,
  }));
});
