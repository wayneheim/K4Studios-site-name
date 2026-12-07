import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
const root=process.cwd(),directory=path.join(root,'tmp/merchant-change-sets');
const manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json')));
const checkout=JSON.parse(fs.readFileSync('tmp/merchant-coordinated/checkout-manifest.json'));
const files=new Set([...checkout.files,'scripts/prepare-merchant-release.mjs']);
const text=file=>fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
const head=file=>{try{return execFileSync('git',['show',manifest.base+':'+file],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).replaceAll('\r\n','\n');}catch{return null;}};
function merge(ours,base,theirs,label) {
 if(ours===base)return theirs;if(theirs===base||ours===theirs)return ours;
 assert.ok(ours!==null&&base!==null&&theirs!==null,'Incompatible file add/delete '+label);
 for(const [name,value] of Object.entries({ours,base,theirs}))fs.writeFileSync(path.join(directory,'merge-'+name),value);
 const result=spawnSync('git',['merge-file','-p',path.join(directory,'merge-ours'),path.join(directory,'merge-base'),path.join(directory,'merge-theirs')],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
 if(result.status!==0){fs.writeFileSync(path.join(directory,'merge-conflict.txt'),label+'\n'+result.stdout);throw Error('Category conflict: '+label+'; inspect tmp/merchant-change-sets/merge-conflict.txt');}
 return result.stdout;
}
const base=new Map([...files].map(file=>[file,head(file)]));
const A=new Map(base),B=new Map(base),combined=new Map([...files].map(file=>[file,text(file)]));
for(const [name,target]of [['A',A],['B',B]])for(const file of manifest.categories[name].files)target.set(file,text(path.join(directory,name,'after',file)));
const C=new Map(combined);
for(const [name,category]of [['A',A],['B',B]])for(const file of manifest.categories[name].files)C.set(file,merge(C.get(file),category.get(file),base.get(file),'remove '+name+' '+file));
const actualC=[...C].filter(([file,value])=>value!==base.get(file));
for(const [file,value] of actualC){assert.ok(value!==null);const target=path.join(directory,'C/after',file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,value);}
const categories={A,B,C};
const results=[];
for(const order of ['ABC','ACB','BAC','BCA','CAB','CBA']) {
 const result=new Map(base);
 for(const name of order)for(const file of files)result.set(file,merge(result.get(file),base.get(file),categories[name].get(file),order+' '+file));
 for(const file of files)assert.equal(result.get(file),combined.get(file),'Final source differs: '+order+' '+file);
 // Revert each category from the combined result, retaining the other two.
 for(const removed of 'ABC') {
  const remaining=[...order].filter(name=>name!==removed);let expected=new Map(base);
  for(const name of remaining)for(const file of files)expected.set(file,merge(expected.get(file),base.get(file),categories[name].get(file),'expected rollback '+file));
  for(const file of files)assert.equal(merge(result.get(file),categories[removed].get(file),base.get(file),'rollback '+removed+' '+file),expected.get(file));
 }
 results.push({order,cleanMerge:true,independentReverts:true});
}
manifest.categories.C={files:actualC.map(([file])=>file),sourceDirectory:'tmp/merchant-change-sets/C/after'};
fs.writeFileSync(path.join(directory,'manifest.json'),JSON.stringify(manifest,null,2));
const report={checkedAt:new Date().toISOString(),base:manifest.base,sourceFilesReviewed:files.size,
 filesByCategory:Object.fromEntries(Object.entries(manifest.categories).map(([name,value])=>[name,value.files])),
 applicationOrders:results,allSourceBytesMatch:true,workingIndexUntouched:true,
 sourceSha256:crypto.createHash('sha256').update([...combined].map(([file,value])=>file+'\0'+value).join('\0')).digest('hex'),
 caveat:'Source separation is verified by actual three-way merges and independent reversions. Serving rollback after a permanent redirect still requires the documented query-compatibility bridge.'};
fs.writeFileSync('docs/merchant-change-separation-2026-12-07.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({sourceFilesReviewed:files.size,categoryCFiles:actualC.length,applicationOrders:results.length,independentReverts:18}));
