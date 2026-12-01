import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

const root=process.cwd(),work=path.join(root,'tmp/function-static-release'),stage=path.join(work,'publish');
assert.ok(!fs.existsSync(stage),'Use a new release directory; never overwrite an existing release.');
const baseline=path.join(work,'baseline/dist');
const remote=JSON.parse(fs.readFileSync(path.join(work,'remote-baseline.json'))).result;
assert.equal(remote.different.length,0,'Baseline must match the published public files');
assert.ok(remote.missing.every(name=>name.startsWith('.netlify/internal/')||name==='netlify.toml'));
const qa=JSON.parse(fs.readFileSync('docs/static-functions-local-2026-11-30.json'));
assert.equal(qa.passed,true);
const retired=file=>path.relative(baseline,file).split(path.sep).some(part=>/^i-[a-z0-9]+-sketch$/i.test(part));
fs.mkdirSync(stage,{recursive:true});
fs.cpSync(baseline,path.join(stage,'dist'),{recursive:true,filter:file=>!retired(file)});
const changed=new Set();
for(const row of [...qa.rows,...qa.expeditionRows])changed.add((row.route+(row.theme?'/themes/'+row.theme:'')).replace(/^\//,'')+'/index.html');
changed.add('Other/Expeditions/index.html');
changed.add('Other/Expeditions/echoes-api-test/index.html');
for(const relative of changed){const destination=path.join(stage,'dist',relative);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.copyFileSync(path.join(root,'dist',relative),destination);}
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
// Keep existing hashed assets for unchanged pages and add new assets for the new HTML.
for(const name of fs.readdirSync('dist/_astro')){
 const source=path.join(root,'dist/_astro',name),destination=path.join(stage,'dist/_astro',name);
 if(!fs.statSync(source).isFile())continue;
 if(fs.existsSync(destination))assert.equal(digest(source),digest(destination),'A stable asset name changed contents: '+name);
 else fs.copyFileSync(source,destination);
}
for(const directory of ['.netlify/build','.netlify/v1','.netlify/edge-functions','netlify/edge-functions','netlify/functions']){
 if(fs.existsSync(directory))fs.cpSync(directory,path.join(stage,directory),{recursive:true});
}
fs.mkdirSync(path.join(stage,'src/data'),{recursive:true});
for(const name of ['editionPolicy.js','editionPolicy.json','editionState.json','seriesRegistry.json']) {
  fs.copyFileSync(path.join(root,'src/data',name),path.join(stage,'src/data',name));
}
for(const filename of ['package.json','netlify.toml','.netlify/netlify.toml']){
 if(!fs.existsSync(filename))continue;
 const destination=path.join(stage,filename);fs.mkdirSync(path.dirname(destination),{recursive:true});
 let text=fs.readFileSync(filename,'utf8');
 if(filename.endsWith('.toml'))for(const [before,after] of [[root.replaceAll('\\','\\\\'),stage.replaceAll('\\','\\\\')],[root.replaceAll('\\','/'),stage.replaceAll('\\','/')]])text=text.replaceAll(before,after);
 fs.writeFileSync(destination,text);
}
fs.writeFileSync(path.join(stage,'.netlify/state.json'),JSON.stringify({siteId:'0849dde2-1b6e-4016-b0f4-1d609f1b8283'}));
let removedFiles=0,removedBytes=0,baselineBytes=0,stageBytes=0,baselineFiles=0,stageFiles=0;
function walk(dir,visit){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())walk(file,visit);else visit(file);}}
walk(baseline,file=>{baselineFiles++;const size=fs.statSync(file).size;baselineBytes+=size;if(retired(file)){removedFiles++;removedBytes+=size;return;}const relative=path.relative(baseline,file).replaceAll('\\','/');if(!changed.has(relative))assert.equal(digest(file),digest(path.join(stage,'dist',relative)),'Unrelated public file changed: '+relative);});
walk(path.join(stage,'dist'),file=>{stageFiles++;stageBytes+=fs.statSync(file).size;});
for(const file of ['google-merchant-feed.xml','product-sitemap.xml'])assert.equal(digest(path.join(stage,'dist',file)),digest(path.join(baseline,file)));
const result={preparedAt:new Date().toISOString(),stage,previousProductionDeploy:remote.productionDeploy,removedSketchFiles:removedFiles,removedSketchBytes:removedBytes,baselineBytes,stageBytes,baselineFiles,stageFiles,changedPublicPages:[...changed],feedPreserved:true,unrelatedPublicFilesPreserved:true,workersChanged:false};
assert.equal(removedFiles,3088);
fs.writeFileSync('docs/static-functions-prepared-2026-11-30.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({...result,changedPublicPages:changed.size}));
