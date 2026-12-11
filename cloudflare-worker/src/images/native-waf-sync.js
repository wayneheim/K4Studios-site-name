// Management-time synchronization only; never run on a visitor image request.
const ZONE='bb6ab9b09eedd5be046ef4940b4ffe20';
export const NATIVE_WAF_POLICY_KEY='manager/native/waf-policy.json';
export function validNativeIp(value){
 const ip=String(value||'');
 if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip))return ip.split('.').every(n=>Number(n)<=255)?ip:null;
 if(!/^[a-fA-F0-9:]+$/.test(ip)||!ip.includes(':'))return null;
 try{return new URL('http://['+ip+']/').hostname.replace(/^\[|\]$/g,'');}catch{return null;}
}
const discovery='googlebot|google-inspectiontool|googleother|apis-google|adsbot-google|googlebot-image|bingbot|bingpreview|msnbot|bingimagesbot|adidxbot|applebot|duckduckbot|yandex|baiduspider|slurp|petalbot|ahrefsbot|ahrefssiteaudit|semrushbot|facebookexternalhit|facebot|twitterbot|pinterestbot|linkedinbot|slackbot|discordbot|telegrambot'.split('|');
const bing='bingbot|bingpreview|msnbot|bingimagesbot|adidxbot'.split('|');
const match=tokens=>'('+tokens.map(t=>'lower(http.user_agent) contains "'+t+'"').join(' or ')+')';
export function nativeEmergencyBranch(ips,enabled=true){
 const valid=[...new Set(ips.map(validNativeIp).filter(Boolean))].sort();
 if(!enabled||!valid.length)return '(http.host eq "k4-native-disabled.invalid")';
 const bypass='((cf.client.bot and '+match(discovery)+') or '+match(bing)+')';
 return '(http.host in {"www.k4studios.com" "k4studios.com" "image-origin.k4studios.com"} and starts_with(http.request.uri.path, "/img/") and ip.src in {'+valid.join(' ')+'} and not '+bypass+')';
}
export async function syncNativeWaf(env,{enabled=null,fetcher=fetch}={}){
 if(env.IMAGE_NATIVE_WAF_SYNC!=='true')return {enabled:false};
 if(!env.IMAGE_NATIVE_WAF_TOKEN||!env.IMAGE_REGISTRY||!env.DB)throw Error('Native WAF synchronization is not configured');
 const store=env.IMAGE_REGISTRY,object=await store.get(NATIVE_WAF_POLICY_KEY),policy=await object?.json();
 if(!/^[a-f0-9]{32}$/.test(policy?.rulesetId||'')||!/^[a-f0-9]{32}$/.test(policy?.ruleId||'')||typeof policy.managedBranch!=='string')throw Error('Native WAF policy is not initialized');
 const lockKey='manager/native/waf-sync-lock.json',now=Date.now(),previous=await store.get(lockKey),old=await previous?.json();
 if(old?.expiresAt>now)throw Error('Native WAF synchronization is busy; retry this admin action');
 const owner=crypto.randomUUID();
 const lock=await store.put(lockKey,JSON.stringify({owner,expiresAt:now+60000}),{onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:'*'}});
 if(!lock)throw Error('Native WAF synchronization is busy; retry this admin action');
 try{
  if(enabled===null){
   const result=await env.DB.prepare("SELECT flag_key, flag_value FROM runtime_flags WHERE flag_key IN ('bot_intel_enabled','bot_block_enabled')").all();
   const flags=Object.fromEntries((result.results||[]).map(r=>[r.flag_key,r.flag_value]));enabled=flags.bot_intel_enabled!=='0'&&flags.bot_block_enabled!=='0';
  }
  const rows=await env.DB.prepare('SELECT ip_hash FROM blocked_ips WHERE is_active = 1 LIMIT 201').all();
  if((rows.results||[]).length>200)throw Error('Native emergency block set exceeds its reviewed bound');
  const branch=nativeEmergencyBranch((rows.results||[]).map(row=>row.ip_hash),enabled);
  const root=`https://api.cloudflare.com/client/v4/zones/${ZONE}/rulesets/${policy.rulesetId}`;
  const call=async(suffix='',options={})=>{
   const response=await fetcher(root+suffix,{...options,headers:{Authorization:'Bearer '+env.IMAGE_NATIVE_WAF_TOKEN,'Content-Type':'application/json'},signal:AbortSignal.timeout(15000)});
   const data=await response.json();
   if(!response.ok||!data.success){
    // Only provider status/codes are exposed; never include request credentials
    // or response messages that could contain private expressions or IPs.
    const codes=(data.errors||[]).map(e=>Number(e.code)).filter(Number.isFinite).join(',');
    throw Error('Native WAF synchronization failed (HTTP '+response.status+(codes?'; code '+codes:'')+')');
   }
   return data.result;
  };
  const before=await call(),target=before.rules.find(r=>r.id===policy.ruleId);
  if(target?.action!=='block'||target.enabled===false||target.expression.split(policy.managedBranch).length!==2)throw Error('Native WAF guard changed outside its managed branch');
  const expression=target.expression.replace(policy.managedBranch,branch);
  if(expression.length>4096)throw Error('Native WAF guard exceeds the reviewed expression size');
  // Verify write permission once even if the initial branch is unchanged. A
  // read-only token must not masquerade as a functioning block-list publisher.
  // Cloudflare PATCH replaces the rule definition; preserve all writable
  // fields rather than sending an expression-only definition without action.
  const patch={expression};
  for(const field of ['action','action_parameters','description','enabled','ref','logging'])if(target[field]!==undefined)patch[field]=target[field];
  if(expression!==target.expression||policy.writeVerified!==true)await call('/rules/'+policy.ruleId,{method:'PATCH',body:JSON.stringify(patch)});
  const after=await call();
  if(after.rules.length!==before.rules.length||after.rules.some((rule,index)=>rule.id!==before.rules[index].id||rule.action!==before.rules[index].action||rule.enabled!==before.rules[index].enabled||rule.expression!==(rule.id===policy.ruleId?expression:before.rules[index].expression)||JSON.stringify(rule.action_parameters)!==JSON.stringify(before.rules[index].action_parameters)))throw Error('Native WAF read-back mismatch; inspect the admin protection state');
  const state={...policy,managedBranch:branch,writeVerified:true,syncedAt:new Date().toISOString(),validIpCount:new Set((rows.results||[]).map(r=>validNativeIp(r.ip_hash)).filter(Boolean)).size};
  await store.put(NATIVE_WAF_POLICY_KEY,JSON.stringify(state),{httpMetadata:{contentType:'application/json'}});
  return {enabled:true,synced:true,validIpCount:state.validIpCount};
 }finally{
  const held=await(await store.get(lockKey))?.json();if(held?.owner===owner)await store.delete(lockKey);
 }
}
