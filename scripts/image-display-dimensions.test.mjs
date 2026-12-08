import {test} from 'node:test';
import assert from 'node:assert/strict';
import {confirmedNominalDisplaySize as confirmed} from '../cloudflare-worker/src/images/display-dimensions.js';
test('nominal rounding needs matching clean owner metadata and repeated identical bytes',()=>{
 const previous={Url:'https://photos.smugmug.com/i-example/L/example.jpg',Width:442,Height:600};
 const fresh={...previous,Watermarked:false},actual={width:442,height:599},hash='a'.repeat(64);
 assert.equal(confirmed(previous,fresh,actual,hash,hash),true);
 for(const [source,dimensions,endHash] of [[fresh,{width:442,height:598},hash],[{...fresh,Watermarked:true},actual,hash],[{...fresh,Url:fresh.Url+'?changed'},actual,hash],[fresh,actual,'b'.repeat(64)]])
  assert.equal(confirmed(previous,source,dimensions,hash,endHash),false);
});
