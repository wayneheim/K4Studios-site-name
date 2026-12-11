// R2 conditional writes serialize reservations across worker instances. Charges
// are conservative: a failed/abandoned attempt never refunds transformations.
export const read = async (bucket,key) => {const object=await bucket.get(key);return {object,value:object?await object.json():null};};
export const cycleOf = now => new Date(now).toISOString().slice(0,7);
export const dayOf = now => new Date(now).toISOString().slice(0,10);
export const nextMonth = now => {const date=new Date(now);return new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1)).toISOString();};
export const nextDay = now => new Date(Date.parse(dayOf(now)+'T00:00:00Z')+86400000).toISOString();
export async function update(bucket,key,change){
 for(let attempt=0;attempt<12;attempt++){
  const {object,value}=await read(bucket,key),next=change(value);if(next===null)return null;
  const saved=await bucket.put(key,JSON.stringify(next),{onlyIf:object?{etagMatches:object.etag}:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
  if(saved)return next;
 }
 throw Error('Ledger contention; retry later');
}
export function verifiedPolicy(policy){return policy?.enabled===true&&policy.imagesPlan==='free'&&policy.verifiedBy&&/^\d{4}-\d{2}$/.test(policy.verifiedCycle||'')&&Number.isInteger(policy.baselineUsed)&&policy.baselineUsed>=0&&Number.isInteger(policy.monthlyLimit)&&policy.monthlyLimit>0&&policy.monthlyLimit<=4500;}
export async function reserveTransforms(bucket,policy,now=Date.now(),count=3){
 if(!Number.isInteger(count)||count<1||count>3)throw Error('Invalid transform reservation');
 if(!verifiedPolicy(policy))return {allowed:false,reason:'Cloud usage verification required',retryAt:null};
 const cycle=cycleOf(now);if(cycle<policy.verifiedCycle)return {allowed:false,reason:'Cloud cycle is not verified',retryAt:null};
 const budget=await update(bucket,'manager/cloud/budget/'+cycle+'.json',old=>{
  const state=old||{cycle,used:cycle===policy.verifiedCycle?policy.baselineUsed:0,limit:policy.monthlyLimit};
  if(state.cycle!==cycle||!Number.isInteger(state.used)||state.used<0||!Number.isInteger(state.limit)||state.limit<1||state.limit>4500)throw Error('Invalid budget record; conversion blocked');
  if(state.used+count>Math.min(state.limit,policy.monthlyLimit)||state.providerExhausted)return null;
  return {...state,used:state.used+count,updatedAt:new Date(now).toISOString()};
 });
 return budget?{allowed:true,reserved:count,cycle,remaining:Math.max(0,budget.limit-budget.used)}:{allowed:false,reason:'Monthly conversion allowance reached',retryAt:nextMonth(now)};
}
export async function reserveWake(bucket,now=Date.now()){
 return !!await update(bucket,'manager/cloud/daily/'+dayOf(now)+'.json',old=>{
  const state=old||{day:dayOf(now),sent:0};return state.sent>=1000?null:{...state,sent:state.sent+1};
 });
}
export async function lockPublisher(bucket,owner,now=Date.now()){
 return !!await update(bucket,'manager/cloud/publisher.json',old=>old&&Date.parse(old.expiresAt)>now?null:{owner,expiresAt:new Date(now+20*60000).toISOString()});
}
export async function assertPublisher(bucket,owner,now=Date.now()){
 const {value}=await read(bucket,'manager/cloud/publisher.json');if(value?.owner!==owner||Date.parse(value.expiresAt)<=now)throw Error('Publisher lease expired');
}
export async function unlockPublisher(bucket,owner){await update(bucket,'manager/cloud/publisher.json',old=>old?.owner===owner?{...old,expiresAt:new Date(0).toISOString()}:null);}
export async function budgetStatus(bucket,policy,now=Date.now()){
 const {value}=await read(bucket,'manager/cloud/budget/'+cycleOf(now)+'.json');
 const verified=verifiedPolicy(policy),used=value?.used??(cycleOf(now)===policy?.verifiedCycle?policy?.baselineUsed:0);
 const daily=(await read(bucket,'manager/cloud/daily/'+dayOf(now)+'.json')).value;
 return {provider:'cloudflare-images',cloudflareVerified:verified,accountUsageKnown:policy?.baselineKnown===true,cloudflareRemaining:verified?(value?.providerExhausted?0:Math.max(0,Math.min(policy.monthlyLimit,value?.limit??policy.monthlyLimit)-(used||0))):null,cloudflareTransformsUsed:used||0,limit:policy?.monthlyLimit??4500,cycle:cycleOf(now),resetsAt:nextMonth(now),dailyDispatchRemaining:Math.max(0,1000-(daily?.sent||0)),dailyDispatchResetsAt:nextDay(now),remainingLabel:verified?'Our cloud cap remaining':'Cloud usage verification required'};
}
