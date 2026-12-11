import test from 'node:test';import assert from 'node:assert/strict';
import {pilotAliases} from './pilot-aliases.mjs';
const fixture=()=>({imageKey:'i-gJ9dPt9',results:['s','m','l'].map(slot=>({slot,key:'webp/i-gJ9dPt9/checksum/profile/'+slot+'/source.webp',sha256:'a'.repeat(64),mime:'image/webp',bytes:10,width:400,height:300}))});
test('private source keys cannot overwrite any of the six exact public destination keys',()=>{
 const aliases=pilotAliases(fixture());
 assert.deepEqual(aliases.map(alias=>alias.destinationKey),[
  'img/i-gJ9dPt9/s.webp',
  'img/i-gJ9dPt9/s/the-pack-horse-western-cowboy-art.webp',
  'img/i-gJ9dPt9/m.webp',
  'img/i-gJ9dPt9/m/the-pack-horse-western-cowboy-art.webp',
  'img/i-gJ9dPt9/l.webp',
  'img/i-gJ9dPt9/the-pack-horse-western-cowboy-art.webp'
 ]);
 assert.equal(new Set(aliases.map(alias=>alias.destinationKey)).size,6);
 for(const alias of aliases){assert.ok(alias.sourceKey.startsWith('webp/'));assert.equal(alias.publicPath.slice(1),alias.destinationKey);assert.notEqual(alias.sourceKey,alias.destinationKey);assert.ok(!('key' in alias));}
});
test('unknown, repeated or restricted derivatives cannot enter the pilot manifest',()=>{
 for(const slot of ['xl','x2','src','s']){const input=fixture();input.results[1].slot=slot;assert.throws(()=>pilotAliases(input),/Unexpected|Unapproved/);}
 const input=fixture();input.imageKey='i-other';assert.throws(()=>pilotAliases(input),/Unexpected/);
});
