export const DAY=86400000;
export function refreshPolicy(state={},now=Date.now()){
 const age=Math.max(0,(now-Date.parse(state.lastChange||new Date(now).toISOString()))/DAY);
 let tier,interval;
 if(state.mode==='closed'){tier='Closed / manual';interval=null;}
 else if(state.mode==='pinned'||age<30){tier='5 minutes';interval=300000;}
 else if(age<60){tier='Daily';interval=DAY;}
 else if(age<90){tier='Weekly';interval=7*DAY;}
 else if(age<120){tier='Twice monthly (15 days)';interval=15*DAY;}
 else if(age<150){tier='Monthly (30 days)';interval=30*DAY;}
 else if(age<180){tier='Every other month (60 days)';interval=60*DAY;}
 else{tier='Closed / manual';interval=null;}
 const checked=Date.parse(state.lastCheck||'1970-01-01');
 // Cron dispatch jitters by milliseconds. Active galleries are due once per
 // five-minute clock slot, rather than skipping a whole slot when a dispatch
 // arrives slightly earlier than the previous one.
 const next=interval===null?null:interval===300000?(Math.floor(checked/interval)+1)*interval:checked+interval;
 return {tier,intervalMs:interval,nextDue:next===null?null:new Date(next).toISOString(),due:interval!==null&&(!!state.pending||next<=now)};
}
export function galleryState(source,stored={},now=Date.now()){
 const state={slug:source.slug,title:source.title,mode:'auto',lastChange:new Date(now).toISOString(),lastCheck:null,...stored};
 return {...state,...refreshPolicy(state,now)};
}
