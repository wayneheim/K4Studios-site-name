import fs from 'node:fs/promises';
import path from 'node:path';
import {bareHostLines} from './lib/canonical-host-audit.mjs';
const repoRoot=process.cwd(),roots=[process.argv[2]||'dist','public'].map(dir=>path.join(repoRoot,dir));
const extensions=new Set(['.html','.xml','.json']),allowed=path.normalize('public/image-manifest.json');
const files=[],results=[],started=performance.now(),cpu=process.cpuUsage();
async function walk(dir) {
 let entries;try{entries=await fs.readdir(dir,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return;throw error;}
 for(const entry of entries){const file=path.join(dir,entry.name);if(entry.isDirectory())await walk(file);else if(entry.isFile()&&extensions.has(path.extname(file).toLowerCase())&&path.relative(repoRoot,file)!==allowed)files.push(file);}
}
for(const root of roots)await walk(root);
let cursor=0;
await Promise.all(Array.from({length:16},async()=>{while(cursor<files.length){
 const index=cursor++,file=files[index],at=performance.now(),text=await fs.readFile(file,'utf8'),readMs=performance.now()-at;
 const lines=bareHostLines(text),scanMs=performance.now()-at-readMs;
 results[index]={file:path.relative(repoRoot,file),lines,readMs,scanMs,bytes:Buffer.byteLength(text)};
}}));
const findings=results.flatMap(row=>row.lines.map(line=>row.file+':'+line));
const used=process.cpuUsage(cpu),report={seconds:(performance.now()-started)/1000,cpuSeconds:(used.user+used.system)/1e6,files:files.length,
 bytes:results.reduce((sum,row)=>sum+row.bytes,0),findings,slowest:results.toSorted((a,b)=>(b.readMs+b.scanMs)-(a.readMs+a.scanMs)).slice(0,12)};
await fs.mkdir('.netlify',{recursive:true});await fs.writeFile('.netlify/canonical-host-audit.json',JSON.stringify(report,null,2)+'\n');
if(findings.length){console.error('Bare K4 host found in rendered public output. Use https://www.k4studios.com for canonical/entity signals.');for(const finding of findings.slice(0,40))console.error('  '+finding);process.exitCode=1;}
else console.log('Canonical host audit passed: rendered public output uses https://www.k4studios.com.');
