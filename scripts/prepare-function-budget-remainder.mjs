import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {parse as parseJS} from '@babel/parser';
const root=process.cwd(),baseline=path.join(root,'tmp/function-static-release/publish'),stage=path.resolve(process.argv[2]||'tmp/function-budget-remainder/publish'),namespace='/_astro/function-budget-v1/';
assert.ok(!fs.existsSync(stage),'Never overwrite a prepared release');
const previous=JSON.parse(fs.readFileSync('docs/static-functions-deployment-2026-11-30.json'));
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const loader=fs.readFileSync('src/data/seriesDefinitions.js','utf8'),ast=parseJS(loader,{sourceType:'module'});
const declaration=ast.program.body.find(node=>node.type==='ExportNamedDeclaration'&&node.declaration?.id?.name==='fetchPricingConfig').declaration;
const body=loader.slice(declaration.body.start,declaration.body.end);
function walk(node,ancestors,visit){if(!node||typeof node!=='object')return;visit(node,ancestors);for(const [key,value]of Object.entries(node)){if(['loc','start','end','extra'].includes(key))continue;if(Array.isArray(value))for(const child of value)walk(child,[...ancestors,node],visit);else if(value&&typeof value==='object')walk(value,[...ancestors,node],visit);}}
function patchPricing(code){
 if(!code.includes('/.netlify/functions/pricingConfig')||!code.includes('/pricingConfig.json'))return {code,changed:false};
 const tree=parseJS(code,{sourceType:'module'}),regions=new Map();
 walk(tree,[],(node,parents)=>{if(node.type!=='StringLiteral'||node.value!=='/.netlify/functions/pricingConfig')return;for(const parent of [...parents].reverse()){
  if(!['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(parent.type)||!parent.async||parent.params.length||parent.body.type!=='BlockStatement')continue;
  const text=code.slice(parent.body.start,parent.body.end);if(text.includes('/pricingConfig.json')){regions.set(parent.body.start,parent.body);break;}
 }});
 for(const region of [...regions.values()].sort((a,b)=>b.start-a.start))code=code.slice(0,region.start)+body+code.slice(region.end);
 return {code,changed:regions.size>0};
}
fs.mkdirSync(stage,{recursive:true});fs.cpSync(path.join(baseline,'dist'),path.join(stage,'dist'),{recursive:true});
const assetDir=path.join(stage,'dist/_astro'),versioned=path.join(stage,'dist',namespace.slice(1));fs.mkdirSync(versioned,{recursive:true});
const changedModules=[];
for(const name of fs.readdirSync(path.join(baseline,'dist/_astro'))){
 const file=path.join(baseline,'dist/_astro',name);if(!fs.statSync(file).isFile())continue;
 let bytes=fs.readFileSync(file);
 if(/\.(js|css)$/.test(name)){let code=bytes.toString('utf8');if(name.endsWith('.js')){const result=patchPricing(code);code=result.code;if(result.changed)changedModules.push(name);}bytes=Buffer.from(code.replaceAll('/_astro/',namespace));}
 fs.writeFileSync(path.join(versioned,name),bytes);
}
assert.ok(changedModules.length,'Expected at least one deployed public pricing loader to update');
// New pre-rendered shells may reference newly compiled hashed assets.
for(const name of fs.readdirSync('dist/_astro')){
 const file=path.join(root,'dist/_astro',name);if(!fs.statSync(file).isFile())continue;
 const target=path.join(assetDir,name);if(fs.existsSync(target))assert.equal(hash(file),hash(target),'An immutable asset name changed bytes: '+name);else fs.copyFileSync(file,target);
 const versionTarget=path.join(versioned,name);if(!fs.existsSync(versionTarget)){
  const bytes=fs.readFileSync(file);fs.writeFileSync(versionTarget,/\.(js|css)$/.test(name)?bytes.toString('utf8').replaceAll('/_astro/',namespace):bytes);
 }
}
let htmlFiles=0;function files(dir,fn){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())files(file,fn);else fn(file);}}
files(path.join(stage,'dist'),file=>{if(!file.endsWith('.html'))return;const before=fs.readFileSync(file,'utf8');fs.writeFileSync(file,before.replaceAll('/_astro/',namespace));htmlFiles++;});
const newPages=['order-confirmation/index.html'];
files('src/pages/admin',file=>{if(file.endsWith('.astro')&&fs.readFileSync(file,'utf8').includes('export const prerender = true;'))newPages.push(path.relative('src/pages',file).replace(/\.astro$/,'/index.html').replaceAll('\\','/'));});
for(const relative of newPages){const destination=path.join(stage,'dist',relative);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,fs.readFileSync(path.join(root,'dist',relative),'utf8').replaceAll('/_astro/',namespace));}
fs.mkdirSync(path.join(stage,'dist/data'),{recursive:true});fs.copyFileSync('dist/data/engrainedData.json',path.join(stage,'dist/data/engrainedData.json'));
fs.copyFileSync('public/expedition-refresh.v1.js',path.join(stage,'dist/expedition-refresh.v1.js'));
for(const directory of ['.netlify/build','.netlify/v1','.netlify/edge-functions','netlify/edge-functions','netlify/functions','netlify/lib'])if(fs.existsSync(directory))fs.cpSync(directory,path.join(stage,directory),{recursive:true});
fs.mkdirSync(path.join(stage,'src/data'),{recursive:true});for(const name of ['editionPolicy.js','editionPolicy.json','editionState.json','seriesRegistry.json','pricingConfig.json'])fs.copyFileSync(path.join(root,'src/data',name),path.join(stage,'src/data',name));
const proxy='\n[[redirects]]\nfrom = "/__k4exp/*"\nto = "https://expeditions-live.k4studios.com/:splat"\nstatus = 200\nforce = true\n';
for(const name of ['package.json','netlify.toml','.netlify/netlify.toml']){
 let text=fs.readFileSync(name,'utf8');if(name.endsWith('.toml')){
  for(const [a,b]of [[root.replaceAll('\\','\\\\'),stage.replaceAll('\\','\\\\')],[root.replaceAll('\\','/'),stage.replaceAll('\\','/')]])text=text.replaceAll(a,b);
  if(!text.includes('from = "/__k4exp/*"'))text+=proxy;
  if(!text.includes('[functions.pricingConfig]'))text+='\n[functions.pricingConfig]\nincluded_files = ["src/data/pricingConfig.json"]\n';
  text+='\n[[headers]]\nfor = "/expedition-refresh.v1.js"\n[headers.values]\nCache-Control = "public, max-age=86400, must-revalidate"\n';
 }
 const destination=path.join(stage,name);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,text);
}
fs.writeFileSync(path.join(stage,'.netlify/state.json'),JSON.stringify({siteId:previous.site_id}));
let preserved=0;files(path.join(baseline,'dist'),file=>{
 const relative=path.relative(path.join(baseline,'dist'),file),target=path.join(stage,'dist',relative);
 if(file.endsWith('.html'))assert.equal(fs.readFileSync(target,'utf8'),fs.readFileSync(file,'utf8').replaceAll('/_astro/',namespace),'Unrelated HTML changed: '+relative);
 else if(!relative.replaceAll('\\','/').startsWith('_astro/'))assert.equal(hash(file),hash(target),'Unrelated public file changed: '+relative);
 preserved++;
});
const record={preparedAt:new Date().toISOString(),previousProductionDeploy:previous.deploy_id,stage,namespace,patchedExistingClientModules:changedModules,existingHTMLUpdatedForNewClientURLs:htmlFiles,newStaticPages:newPages,publicDataFile:'data/engrainedData.json',unrelatedContentAndCopyPreserved:true,baselineFilesChecked:preserved,adminDataReadsAndWritesDynamic:true,expeditionPublisher:'docs/expedition-refresh-deployment-2026-11-30.json',remainingSSR:JSON.parse(fs.readFileSync('.netlify/ssr-routing-budget.json')).paths};
fs.writeFileSync('docs/function-budget-remainder-prepared-2026-11-30.json',JSON.stringify(record,null,2)+'\n');console.log(JSON.stringify(record));
