import test from 'node:test';import assert from 'node:assert/strict';import {createEventBuffer} from './analytics-buffer.mjs';
const event=(n,event='collection_filter')=>({event_id:'event-'+n,event,session_id:'session',visitor_id:'visitor',event_ts_ms:123000+n,event_order:n,image_id:'i-test',gallery_id:'Galleries/Test',theme:'cowboys',trigger:'theme',cart_image_ids:['i-one','i-two']});
function fixture(send,options={}){const timers=new Map(),calls=[];let serial=0;const buffer=createEventBuffer({send:async batch=>{calls.push(structuredClone(batch));return send?send(batch):{accepted_ids:batch.events.map(e=>e.event_id)};},schedule:(fn,delay)=>{const id=++serial;timers.set(id,{fn,delay});return id;},cancel:id=>timers.delete(id),uuid:()=>String(++serial),...options});return {buffer,timers,calls};}
test('idle buffers send no heartbeats; the first action arms exactly one five-second flush',async()=>{
 const {buffer,timers,calls}=fixture();assert.equal(timers.size,0);buffer.add(event(1));buffer.add(event(2));assert.equal(timers.size,1);assert.equal([...timers.values()][0].delay,5000);await buffer.flush();assert.equal(calls.length,1);assert.equal(timers.size,0);await buffer.flush();assert.equal(calls.length,1);
});
test('ten actions use one request while preserving every payload, original timestamp/order and attribution',async()=>{
 const {buffer,calls}=fixture(),events=Array.from({length:10},(_,n)=>event(n));events.forEach(value=>buffer.add(value));await buffer.flush();assert.equal(calls.length,1);assert.deepEqual(calls[0].events,events);assert.equal(buffer.state().queued.length,0);
});
test('partial acknowledgement retries only unacknowledged events with their original IDs and fields',async()=>{
 let attempt=0;const {buffer,calls}=fixture(batch=>({accepted_ids:++attempt===1?[batch.events[0].event_id]:batch.events.map(e=>e.event_id)}));buffer.add(event(1));buffer.add(event(2));await buffer.flush();assert.equal(buffer.state().queued.length,1);await buffer.flush();assert.deepEqual(calls[1].events,[event(2)]);assert.equal(buffer.state().queued.length,0);
});
test('important commerce flushes immediately without erasing its sequence or batching detail',async()=>{
 const {buffer,calls}=fixture();buffer.add(event(1));buffer.add(event(2,'native_checkout_start'),{important:true});await buffer.flush();assert.equal(calls.length,1);assert.deepEqual(calls[0].events,[event(2,'native_checkout_start'),event(1)]);assert.equal(buffer.state().queued.length,0);
});
test('network failure retains event IDs, caps retries and stops timers when only held events remain',async()=>{
 const {buffer,timers,calls}=fixture(()=>{throw Error('offline');});buffer.add(event(1));await buffer.flush();await buffer.flush();await buffer.flush();assert.equal(calls.length,2);assert.equal(buffer.state().queued[0].event_id,'event-1');assert.equal(buffer.state().held,true);assert.equal(timers.size,0);
});
test('an unacknowledged beacon enqueue is retained, and duplicate IDs cannot mutate an original event',async()=>{
 const {buffer,calls}=fixture(()=>undefined);const original=event(1);buffer.add(original);original.theme='mutated';buffer.add(event(1));assert.throws(()=>buffer.add({...event(1),theme:'different'}),/collision/);await buffer.flush();assert.equal(buffer.state().queued.length,1);assert.equal(calls[0].events[0].theme,'cowboys');
});
test('payload and queue bounds fail explicitly rather than silently dropping data',async()=>{
 const {buffer}=fixture(undefined,{maxQueued:1});buffer.add(event(1));assert.throws(()=>buffer.add(event(2)),/Queue full/);
 const small=fixture(undefined,{maxBytes:100});assert.throws(()=>small.buffer.add(event(1)),/too large/);assert.throws(()=>buffer.add({...event(1),event_order:null}),/timing\/order/);await buffer.flush();
});
test('commerce arriving during a pending send flushes next without waiting for the ordinary timer',async()=>{
 let release;const {buffer,calls}=fixture(async batch=>{if(batch.events[0].event_id==='event-1')await new Promise(resolve=>{release=resolve;});return {accepted_ids:batch.events.map(e=>e.event_id)};});
 buffer.add(event(1));const pending=buffer.flush();await Promise.resolve();buffer.add(event(2,'native_checkout_start'),{important:true});release();await pending;await buffer.flush();assert.equal(calls.length,2);assert.equal(calls[1].events[0].event,'native_checkout_start');
});
