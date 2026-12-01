// Existing read-only owner connection, stored only as encrypted secrets on the
// private test converter. No browser, Netlify, or production Worker receives it.
import fs from 'node:fs';import dotenv from 'dotenv';import {createImageCloudflareClient} from './lib/image-cloudflare-client.mjs';
const name='k4-image-cloud-test',cf=createImageCloudflareClient(process.cwd());
try{
 const deployment=JSON.parse(fs.readFileSync('tmp/image-migration/cloud/deployment.json'));if(deployment.worker!==name)throw Error('Unexpected cloud target');
 const auth=JSON.parse(fs.readFileSync('tmp/image-migration/cloud/auth.json'));const headers={Authorization:'Bearer '+auth.token};
 const status=await fetch(deployment.origin+'/status',{headers,signal:AbortSignal.timeout(30000)});if(!status.ok||(await status.json()).enabled)throw Error('Expected disabled test converter');
 const local={};for(const filename of ['.env','.env.local'])if(fs.existsSync(filename))Object.assign(local,dotenv.parse(fs.readFileSync(filename)));Object.assign(local,process.env);
 const owner=JSON.parse(fs.readFileSync('tmp/smugmug-owner-auth.json'));
 const secrets={SMUGMUG_API_KEY:local.SMUGMUG_API_KEY,SMUGMUG_API_SECRET:local.SMUGMUG_API_SECRET,SMUGMUG_ACCESS_TOKEN:owner.SMUGMUG_ACCESS_TOKEN,SMUGMUG_ACCESS_TOKEN_SECRET:owner.SMUGMUG_ACCESS_TOKEN_SECRET,SMUGMUG_OWNER_URI:owner.userUri};
 if(Object.values(secrets).some(value=>typeof value!=='string'||!value.trim()))throw Error('Owner connection incomplete');
 for(const [secret,value]of Object.entries(secrets))await cf.json('workers/scripts/'+name+'/secrets','PUT',{name:secret,text:value,type:'secret_text'});
 let verified=false;for(let attempt=0;attempt<8;attempt++){const response=await fetch(deployment.origin+'/owner-status',{headers,signal:AbortSignal.timeout(30000)});if(response.ok&&(await response.json()).ownerVerified){verified=true;break;}await response.body?.cancel();await new Promise(resolve=>setTimeout(resolve,1000));}
 if(!verified)throw Error('Cloud owner verification unavailable');
 const report={checkedAt:new Date().toISOString(),worker:name,ownerVerified:true,permission:'Existing SmugMug read-only owner OAuth',storage:'Cloudflare encrypted Worker secrets',conversionEnabled:false,productionChanged:false,transformationsUsed:0};
 fs.writeFileSync('docs/image-cloud-owner-connection-2026-11-30.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch{console.error('Cloud owner setup did not finish; credentials and provider responses suppressed.');process.exitCode=1;}
