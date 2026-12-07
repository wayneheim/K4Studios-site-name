// Separate commits/branches via temporary indexes; never checkout or stage the
// user's mixed working tree. Remote publication is a separate explicit action.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const root=process.cwd(),directory=path.join(root,'tmp/merchant-change-sets');
const manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json')));
function git(args,env,input){return execFileSync('git',args,{cwd:root,env:{...process.env,...env},input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();}
const indexHash=()=>{try{return git(['hash-object','.git/index']);}catch{return null;}};
const before=indexHash();
function commit(name,parent,files,message) {
 const index=path.join(directory,'commit-index-'+name);assert.ok(!fs.existsSync(index),'Commit index already exists: '+name);
 const env={GIT_INDEX_FILE:index};git(['read-tree',parent],env);
 for(const [file,source]of files) {
  const bytes=fs.readFileSync(source),blob=git(['hash-object','-w','--stdin'],{},bytes);
  git(['update-index','--add','--cacheinfo','100644,'+blob+','+file],env);
 }
 const tree=git(['write-tree'],env),sha=git(['commit-tree',tree,'-p',parent],{},message+'\n');return sha;
}
const version=(name,file)=>path.join(directory,name,'after',file);
const A=manifest.categories.A.files.map(file=>[file,version('A',file)]);
const B=manifest.categories.B.files.map(file=>[file,version('B',file)]);
const a=commit('A',manifest.base,A,'Speed up the complete local build without skipping generators or guards [skip netlify]');
const bStandalone=commit('B-standalone',manifest.base,B,'Preserve the selected Merchant product in the existing ordering modal [skip netlify]');
// Apply B to the A tree by its independently merged, reviewed source versions.
const combinedAB=[];
for(const file of manifest.categories.B.files) {
 let base;try{base=git(['show',manifest.base+':'+file]);}catch{base=null;}
 const aValue=manifest.categories.A.files.includes(file)?fs.readFileSync(version('A',file),'utf8'):base;
 let value=fs.readFileSync(version('B',file),'utf8');
 if(base!==null&&aValue.trimEnd()!==base.trimEnd()) {
  for(const [label,text]of Object.entries({ours:aValue,base:base+'\n',theirs:value}))fs.writeFileSync(path.join(directory,'commit-'+label),text);
  value=git(['merge-file','-p',path.join(directory,'commit-ours'),path.join(directory,'commit-base'),path.join(directory,'commit-theirs')]);
 }
 const target=path.join(directory,'AB',file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,value.trimEnd()+'\n');combinedAB.push([file,target]);
}
const b=commit('AB',a,combinedAB,'Preserve the selected Merchant product in the existing ordering modal [skip netlify]');
const zero='0'.repeat(40);
git(['update-ref','refs/heads/review/build-performance-2026-12-07',a,zero]);
git(['update-ref','refs/heads/review/merchant-modal-selection-2026-12-07',bStandalone,zero]);
git(['update-ref','refs/heads/release/merchant-shared-chapters-2026-12-07',b,zero]);
assert.equal(indexHash(),before,'Working index changed');
const report={base:manifest.base,buildPerformance:a,modalStandalone:bStandalone,modalOnBuildPerformance:b,
 architecturePending:true,workingIndexUntouched:true,remotePushed:false};
fs.writeFileSync(path.join(directory,'commits.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
