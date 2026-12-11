import {read,update} from './ledger.js';
const LIMIT=8_000_000_000,OVERHEAD=16384;
// Three current account buckets, including audio and the earlier image pilot.
// The additional margin below the account allowance covers concurrent audio
// changes; this does not claim control over unrelated future account products.
export async function refreshStorage(env,now=Date.now()){
 const bucket=env.IMAGE_REGISTRY,{value}=await read(bucket,'manager/cloud/storage.json');
 if(value&&now-Date.parse(value.checkedAt)<3600000&&(!env.IMAGE_PUBLIC_DISPLAY||value.includesPublicDisplay===true))return value;
 let bytes=0,objects=0;
 for(const name of ['IMAGE_REGISTRY','AUDIO_ARCHIVE','IMAGE_PILOT',...(env.IMAGE_PUBLIC_DISPLAY?['IMAGE_PUBLIC_DISPLAY']:[])]){
  if(!env[name])throw Error('Account storage verification unavailable');let cursor;
  do{const page=await env[name].list({limit:1000,...(cursor?{cursor}:{})});for(const item of page.objects){bytes+=item.size+OVERHEAD;objects++;}cursor=page.truncated?page.cursor:null;}while(cursor);
 }
 const result={accountedBytes:bytes,objects,limit:LIMIT,includesPublicDisplay:!!env.IMAGE_PUBLIC_DISPLAY,checkedAt:new Date(now).toISOString()};
 await bucket.put('manager/cloud/storage.json',JSON.stringify(result),{httpMetadata:{contentType:'application/json'}});return result;
}
export async function reserveStorage(env,bytes){
 await refreshStorage(env);const reservation=await update(env.IMAGE_REGISTRY,'manager/cloud/storage.json',old=>old&&old.accountedBytes+bytes+OVERHEAD<=LIMIT?{...old,accountedBytes:old.accountedBytes+bytes+OVERHEAD}:null);
 if(!reservation)throw Error('Free storage guard reached');
}
