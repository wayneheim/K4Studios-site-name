// Transport prototype only. No production analytics import, fetch, schema or timer
// is created merely by importing this module. Tests inject transport and clock.
export function createEventBuffer({send,schedule,cancel,uuid,maxEvents=10,maxBytes=48*1024,maxQueued=1000}) {
  const queued=new Map();let timer=null,inflight=null,lastError=null;
  const eligible=()=>[...queued.values()].filter(item=>item.attempts<2);
  const arm=()=>{if(timer===null&&!inflight&&eligible().length)timer=schedule(()=>{timer=null;void flush();},5000);};
  function add(event,{important=false}={}) {
    if(!event.session_id||!Number.isFinite(event.event_ts_ms)||!Number.isInteger(event.event_order))throw Error('Original session/timing/order required');
    const payload=structuredClone({...event,event_id:event.event_id||uuid()});
    if(new TextEncoder().encode(JSON.stringify({version:1,events:[payload]})).length>maxBytes)throw Error('Event too large; explicit fallback required');
    const previous=queued.get(payload.event_id);
    if(previous){if(JSON.stringify(previous.payload)!==JSON.stringify(payload))throw Error('Event ID collision');return payload.event_id;}
    if(queued.size>=maxQueued)throw Error('Queue full; explicit fallback required');
    queued.set(payload.event_id,{payload,important,attempts:0});
    if(important||eligible().length>=maxEvents)void flush();else arm();
    return payload.event_id;
  }
  function flush() {
    if(inflight)return inflight;
    if(timer!==null){cancel(timer);timer=null;}
    const selected=[];
    for(const item of eligible().sort((a,b)=>Number(b.important)-Number(a.important))){
      const candidate=[...selected,item];
      if(new TextEncoder().encode(JSON.stringify({version:1,events:candidate.map(value=>value.payload)})).length>maxBytes)break;
      selected.push(item);if(selected.length>=maxEvents)break;
    }
    if(!selected.length)return Promise.resolve({sent:0});
    selected.forEach(item=>item.attempts++);
    inflight=Promise.resolve().then(async()=>{
      try {
        const response=await send({version:1,events:structuredClone(selected.map(item=>item.payload))});
        const acknowledged=new Set(response?.accepted_ids||[]);
        for(const item of selected)if(acknowledged.has(item.payload.event_id))queued.delete(item.payload.event_id);
        lastError=null;return {sent:selected.length,acknowledged:selected.filter(item=>acknowledged.has(item.payload.event_id)).length};
      } catch(error){lastError=error.message;return {sent:selected.length,acknowledged:0,error:lastError};}
      finally {inflight=null;if(eligible().some(item=>item.important&&item.attempts===0))void flush();else arm();}
    });
    return inflight;
  }
  return {add,flush,state:()=>({queued:[...queued.values()].map(item=>({...structuredClone(item.payload),attempts:item.attempts})),held:eligible().length<queued.size,lastError})};
}
