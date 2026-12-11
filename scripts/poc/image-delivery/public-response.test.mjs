import test from 'node:test';import assert from 'node:assert/strict';
import {publicAliasResponse} from './public-response.mjs';
const now=Date.UTC(2026,11,9,23),etag='"current-hash"';
const proof=()=>({kind:'current-published-generation',slot:'l',publishedEtag:etag,selectedEtag:etag,validatedAt:now});
const stored=()=>new Response('pixels',{headers:{ETag:etag,Age:'130259',Date:new Date(now-130259000).toUTCString(),Expires:new Date(now+31536000000).toUTCString(),'Cache-Control':'public, max-age=31536000, immutable','Content-Length':'6','Content-Type':'image/webp','X-Robots-Tag':'noai, noimageai','X-Content-Type-Options':'nosniff'}});
test('validating the published alias refreshes response metadata without discarding immutable bytes',async()=>{
 const original=stored(),result=publicAliasResponse(original.clone(),new Request('https://fixture.test/image.webp'),proof(),now);
 assert.equal(await result.text(),'pixels');assert.equal(result.headers.get('Age'),null);assert.equal(result.headers.get('Date'),new Date(now).toUTCString());assert.equal(result.headers.get('Expires'),null);
 assert.equal(result.headers.get('Cache-Control'),'public, max-age=86400, must-revalidate');assert.equal(original.headers.get('Age'),'130259');
 assert.equal(result.headers.get('X-Robots-Tag'),'noai, noimageai');assert.equal(result.headers.get('X-Content-Type-Options'),'nosniff');
});
test('pending or stale generation proof cannot relabel old pixels fresh',()=>{
 for(const change of [{selectedEtag:'"old"'},{publishedEtag:'"replacement"'},{validatedAt:now-1001},{validatedAt:now+1},{kind:'pending-source'},{slot:'xl'}])assert.throws(()=>publicAliasResponse(stored(),new Request('https://fixture.test/image'),{...proof(),...change},now),/must be validated/);
});
test('GET and HEAD validators produce bodyless 304 with the same fresh policy',async()=>{
 for(const method of ['GET','HEAD']){const r=publicAliasResponse(stored(),new Request('https://fixture.test/image',{method,headers:{'If-None-Match':'"other", W/'+etag}}),proof(),now);assert.equal(r.status,304);assert.equal(await r.text(),'');assert.equal(r.headers.get('Content-Length'),null);assert.equal(r.headers.get('Cache-Control'),'public, max-age=86400, must-revalidate');}
});
test('a changed validator returns new pixels and HEAD preserves their declared length',async()=>{
 const r=publicAliasResponse(stored(),new Request('https://fixture.test/image',{headers:{'If-None-Match':'"old"'}}),proof(),now);assert.equal(r.status,200);assert.equal(await r.text(),'pixels');
 const head=publicAliasResponse(stored(),new Request('https://fixture.test/image',{method:'HEAD'}),proof(),now);assert.equal(head.status,200);assert.equal(await head.text(),'');assert.equal(head.headers.get('Content-Length'),'6');
});
test('error responses keep their existing failure policy',()=>{
 const missing=new Response('missing',{status:404,headers:{'Cache-Control':'no-store'}});assert.equal(publicAliasResponse(missing,new Request('https://fixture.test/image'),null,now),missing);
});
