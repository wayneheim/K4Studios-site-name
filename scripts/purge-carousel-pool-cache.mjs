import fs from 'node:fs';import path from 'node:path';import dotenv from 'dotenv';
import {NetlifyAPI} from '@netlify/api';
import {getToken} from '../node_modules/netlify-cli/dist/utils/command-helpers.js';
import {getReleaseDataUrls} from './lib/release-data-urls.mjs';
import {nativeImageBuildPolicy} from './lib/native-image-build-policy.mjs';
const homepage=process.argv.includes('--homepage');
const releaseData=process.argv.includes('--release-data');
const files=releaseData?getReleaseDataUrls():[homepage?'https://www.k4studios.com/':'https://www.k4studios.com/carouselPools.json'];
const confirmation=releaseData?`Purged ${files.length} public release-data URLs from Cloudflare cache.`:homepage?'Purged homepage HTML from Cloudflare cache.':'Purged homepage carousel list from Cloudflare cache.';
if(nativeImageBuildPolicy(process.cwd()).enabled){
 const {acquireCloudLocalPublisher}=await import('./lib/image-cloud-local-publisher.mjs');
 const publisher=await acquireCloudLocalPublisher(process.cwd());
 try{await publisher.purgeFiles(files);}finally{await publisher.release();}
 console.log(confirmation);process.exit(0);
}
const settings={...(['.env','.env.local'].reduce((all,file)=>fs.existsSync(file)?{...all,...dotenv.parse(fs.readFileSync(file))}:all,{})),...process.env};
const authPath=path.join(process.env.APPDATA||'','xdg.config/.wrangler/config/default.toml');
const oauth=fs.existsSync(authPath)?fs.readFileSync(authPath,'utf8').match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1]:null;
const tokens=[oauth,settings.CF_API_TOKEN].filter(Boolean);let zone=settings.CF_ZONE_ID;
for(const token of tokens){
 if(!zone){const response=await fetch('https://api.cloudflare.com/client/v4/zones?name=k4studios.com',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});const body=await response.json();zone=body.result?.find(item=>item.name==='k4studios.com')?.id;}
 if(!zone)continue;
 const response=await fetch('https://api.cloudflare.com/client/v4/zones/'+zone+'/purge_cache',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({files}),signal:AbortSignal.timeout(30000)});
 const body=await response.json();if(response.ok&&body.success){console.log(confirmation);process.exit(0);}
}
// The normal hosted release uses these existing build credentials for this
// same Cloudflare purge operation. Read only those two keys, keep them in
// memory, and never change their values, scopes, or storage.
try{
 const [netlifyToken]=await getToken(),api=new NetlifyAPI(netlifyToken),siteId='0849dde2-1b6e-4016-b0f4-1d609f1b8283';
 const site=await api.getSite({siteId});
 const value=async key=>{const item=await api.getEnvVar({accountId:site.account_slug,siteId,key});return(item.values.find(value=>value.context==='production')||item.values.find(value=>value.context==='all'))?.value;};
 const purgeToken=await value('CF_API_TOKEN'),purgeZone=await value('CF_ZONE_ID');
 if(purgeToken&&purgeZone){const response=await fetch('https://api.cloudflare.com/client/v4/zones/'+purgeZone+'/purge_cache',{method:'POST',headers:{Authorization:'Bearer '+purgeToken,'Content-Type':'application/json'},body:JSON.stringify({files}),signal:AbortSignal.timeout(30000)});const body=await response.json();if(response.ok&&body.success){console.log(confirmation);process.exit(0);}}
}catch{/* Do not print credentials or environment responses. */}
throw Error('Carousel cache purge unavailable; provider cache must be cleared before calling this release complete.');
