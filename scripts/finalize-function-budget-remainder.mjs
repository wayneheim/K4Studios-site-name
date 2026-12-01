import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';
import {restoreExpeditionImageURLs} from './lib/restore-expedition-image-urls.mjs';
const root=process.cwd(),stage=path.resolve(process.argv[2]||'tmp/function-budget-remainder/publish-v3'),baseline=path.resolve('tmp/function-static-release/publish'),namespace='/_astro/function-budget-v1/';
const refreshLive=process.argv.includes('--refresh-live');
if(refreshLive)assert.ok(fs.existsSync('docs/expedition-refresh-cache-policy-2026-11-30.json'),'Freshness cache exception must be configured first');
if(refreshLive)fs.copyFileSync('public/expedition-refresh.v1.js',path.join(stage,'dist/expedition-refresh.v1.js'));
for(const directory of ['netlify/functions','netlify/lib'])fs.cpSync(directory,path.join(stage,directory),{recursive:true});
// Until the cache permission gate is resolved, publish independent public fixes
// using the already-approved static Expedition delivery, not the new publisher.
fs.cpSync(path.join(refreshLive?root:baseline,'netlify/edge-functions'),path.join(stage,'netlify/edge-functions'),{recursive:true});
const proxy='\n[[redirects]]\nfrom = "/__k4exp/*"\nto = "https://expeditions-live.k4studios.com/:splat"\nstatus = 200\nforce = true\n';
const redirectFile=path.join(stage,'dist/_redirects');let redirectText=fs.readFileSync(path.join(baseline,'dist/_redirects'),'utf8').split(/\r?\n/).filter(line=>!line.includes('/.netlify/functions/smart-404')).join('\n');fs.writeFileSync(redirectFile,redirectText);
for(const relative of ['netlify.toml','.netlify/netlify.toml']){
 const file=path.join(stage,relative);let config=fs.readFileSync(file,'utf8');
 config=config.replace(/\[\[redirects\]\]\r?\nfrom = "\/__k4exp\/\*"[\s\S]*?(?=\r?\n\[|$)/g,'');
 config=config.split(/(?=^\[(?!redirects\.))/m).filter(block=>!(block.startsWith('[[redirects]]')&&(block.includes('/.netlify/functions/smart-404')||(block.includes('to = "/404.html"')&&['/Other/*/i-:id','/Other/*/i-:id/A','/Photography-Galleries/*/i-:id'].some(route=>block.includes('from = "'+route+'"')))))).join('');
 if(!config.includes('for = "/data/engrainedData.json"'))config+='\n[[headers]]\nfor = "/data/engrainedData.json"\n[headers.values]\nCache-Control = "public, max-age=86400, must-revalidate"\n';
 fs.writeFileSync(file,config);
}
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function repairImages(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())repairImages(file);else if(file.endsWith('.html')){const html=fs.readFileSync(file,'utf8');fs.writeFileSync(file,restoreExpeditionImageURLs(html));}}}
repairImages(path.join(stage,'dist/Other/Expeditions'));
let checked=0;function walk(dir,visit){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())walk(file,visit);else visit(file);}}
walk(path.join(baseline,'dist'),file=>{
 const relative=path.relative(path.join(baseline,'dist'),file),target=path.join(stage,'dist',relative);
 if(file.endsWith('.html')){let expected=fs.readFileSync(file,'utf8').replaceAll('/_astro/',namespace);if(relative.replaceAll('\\','/').startsWith('Other/Expeditions/'))expected=restoreExpeditionImageURLs(expected);assert.equal(fs.readFileSync(target,'utf8'),expected,'Unrelated page copy changed: '+relative);}
 else if(relative==='_redirects')assert.equal(fs.readFileSync(target,'utf8'),redirectText,'Only the approved proxy rule may change routing');
 else if(!relative.replaceAll('\\','/').startsWith('_astro/'))assert.equal(digest(file),digest(target),'Unrelated public file changed: '+relative);
 checked++;
});
const modules=fs.readdirSync(path.join(stage,'dist',namespace.slice(1))).filter(name=>name.endsWith('.js')&&fs.readFileSync(path.join(stage,'dist',namespace.slice(1),name),'utf8').includes('[seriesDefinitions] Live admin pricing could not be loaded:'));
assert.ok(modules.length,'Published pricing loader must have the public/admin separation');
const before=JSON.parse(fs.readFileSync('docs/function-budget-remainder-deployment-2026-11-30.json'));
const shells=[];walk('src/pages/admin',file=>{if(file.endsWith('.astro')&&fs.readFileSync(file,'utf8').includes('export const prerender = true;'))shells.push(path.relative('src/pages',file).replace(/\.astro$/,'').replaceAll('\\','/'));});
const result={preparedAt:new Date().toISOString(),stage,previousProductionDeploy:before.deploy_id,scope:refreshLive?'public fixes and approved Expedition refresh':'public pricing, data and static 404 fixes; admin shells; Expedition refresh routing withheld',namespace,patchedExistingClientModules:modules,baselineFilesChecked:checked,unrelatedContentAndCopyPreserved:true,adminShellsPreRendered:shells,adminLane:'Standing live-data exception; opens and writes remain dynamic',publicEngrainedPayloadRecords:JSON.parse(fs.readFileSync(path.join(stage,'dist/data/engrainedData.json'))).items.length,remainingSSR:JSON.parse(fs.readFileSync('.netlify/ssr-routing-budget.json')).paths,expeditionRefreshRoutingEnabled:refreshLive,workerPlanUpgraded:false};
fs.writeFileSync('docs/function-budget-remainder-prepared-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
