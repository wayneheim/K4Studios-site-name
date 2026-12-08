import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {getToken} from '../node_modules/netlify-cli/dist/utils/command-helpers.js';
import {pathToFileURL} from 'node:url';

// Cached HTML can outlive a deploy. Keep its content-addressed modules available.
// This copies physical assets only; it adds no routes, functions, or cache rules.
export async function preserveDeploymentAssets({directory='dist',deployIds=[],report='.netlify/retained-deploy-assets.json'}={}) {
  const output=path.resolve(directory),assetRoot=path.join(output,'_astro');
  assert.ok(fs.existsSync(assetRoot),'Build the current assets before preserving older ones.');
  const [token]=await getToken();assert.ok(token,'Existing Netlify authentication is required.');
  const siteId='0849dde2-1b6e-4016-b0f4-1d609f1b8283';
  async function api(suffix){const r=await fetch('https://api.netlify.com/api/v1/'+suffix,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(45000)});assert.ok(r.ok,'Netlify manifest HTTP '+r.status);return r.json();}
  if(!deployIds.length){
    const [site,history]=await Promise.all([api('sites/'+siteId),api('sites/'+siteId+'/deploys?per_page=20')]);
    deployIds=[...new Set([site.published_deploy.id,...history.filter(d=>d.state==='ready'&&d.context==='production').slice(0,4).map(d=>d.id)])];
  }
  const added=[],sources=[];
  for(const deployId of deployIds){
    assert.match(deployId,/^[a-f0-9]{24}$/);
    const files=(await api('deploys/'+deployId+'/files')).filter(f=>f.path?.startsWith('/_astro/'));
    sources.push({deployId,assets:files.length});
    for(let start=0;start<files.length;start+=8)await Promise.all(files.slice(start,start+8).map(async file=>{
      const destination=path.resolve(output,'.'+file.path);
      assert.ok(destination.startsWith(assetRoot+path.sep),'Asset path must stay inside dist/_astro.');
      if(fs.existsSync(destination)){
        assert.equal(crypto.createHash('sha1').update(fs.readFileSync(destination)).digest('hex'),file.sha,'Immutable asset name changed bytes: '+file.path);
        return;
      }
      const response=await fetch('https://'+deployId+'--k4studios.netlify.app'+file.path,{signal:AbortSignal.timeout(45000)});
      assert.ok(response.ok,'Download retained asset HTTP '+response.status);
      const bytes=Buffer.from(await response.arrayBuffer());
      assert.equal(crypto.createHash('sha1').update(bytes).digest('hex'),file.sha,'Retained asset checksum');
      fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,bytes,{flag:'wx'});
      added.push({path:file.path,deployId,bytes:bytes.length});
    }));
  }
  const result={checkedAt:new Date().toISOString(),directory:output,sources,addedCount:added.length,added,servingChanges:'Only additional physical hashed assets; no functions or cache-policy changes'};
  fs.mkdirSync(path.dirname(report),{recursive:true});fs.writeFileSync(report,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({sources:sources.length,retainedAssetsAdded:added.length,report}));return result;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const args=process.argv.slice(2),value=(flag,fallback)=>args.includes(flag)?args[args.indexOf(flag)+1]:fallback;
 await preserveDeploymentAssets({directory:value('--dir','dist'),deployIds:args.flatMap((arg,i)=>arg==='--from'?[args[i+1]]:[]),report:value('--report','.netlify/retained-deploy-assets.json')});
}
