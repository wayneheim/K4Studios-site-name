import fs from 'node:fs';import path from 'node:path';import dotenv from 'dotenv';import {build} from 'esbuild';
const key=process.env.SMUGMUG_API_KEY||dotenv.parse(fs.readFileSync('.env.local')).SMUGMUG_API_KEY;
if(!key)throw Error('Existing SmugMug read key unavailable');
const compiled=await build({entryPoints:['src/data/Other/Expeditions/shoots.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {expeditions}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
async function api(uri,query={}){const url=new URL(uri,'https://api.smugmug.com');url.searchParams.set('APIKey',key);for(const [k,v]of Object.entries(query))url.searchParams.set(k,v);let r;try{r=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000)});}catch{throw Error('SmugMug read request failed');}if(!r.ok)throw Error('SmugMug HTTP '+r.status);return r.json();}
const records=[];
for(const expedition of expeditions){const lookup=await api('/api/v2/user/wayne-heim!urlpathlookup',{urlpath:new URL(expedition.galleryUrl).pathname}),uri=lookup.Response.Album.Uri;const body=await api(uri),album=body.Response.Album;records.push({...expedition,albumUri:uri,observedMetadata:Object.fromEntries(Object.entries(album).filter(([k])=>/Last|Updated|Sort|ImageCount/.test(k)))});}
fs.mkdirSync('tmp/function-budget-remainder',{recursive:true});fs.writeFileSync('tmp/function-budget-remainder/expedition-sources.json',JSON.stringify(records,null,2)+'\n');console.log(JSON.stringify(records.map(r=>({slug:r.slug,albumUri:r.albumUri,metadata:r.observedMetadata}))));
