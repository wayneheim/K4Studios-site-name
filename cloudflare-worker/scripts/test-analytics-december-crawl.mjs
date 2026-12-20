import assert from 'node:assert/strict';
import {shouldPersistAnalyticsEvent,isObservedLinuxHomepageCrawl} from '../src/shared/analytics-write-gate.js';
import {buildV3RollupBatch} from '../src/analytics/v3/model.js';
import worker from '../src/analytics/worker.js';

const ua='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const page='/Other/Archive/i-example';
const context={pagePath:page};
function request({browser=ua,cookie='',verified=false}={}) {
  return {headers:new Headers({'User-Agent':browser,Referer:'https://www.k4studios.com/',Cookie:cookie}),
    cf:{country:'US',continent:'NA',asn:7922,botManagement:{verifiedBot:verified}}};
}
const row={id:1,ts:'2026-12-13 15:00:00',source:'js',event_type:'page_view',page,
  ua,referer:'https://www.k4studios.com/',country:'US',cf_asn:7922,
  session_id:'crawl-session',visitor_id:'crawl-visitor'};
assert.equal(isObservedLinuxHomepageCrawl(row),true);
assert.equal(shouldPersistAnalyticsEvent(request(),'page_view',context),false);
assert.equal(shouldPersistAnalyticsEvent(request(),'chapter_view',context),false);
for(const overrides of [{browser:ua.replace('158.','159.')},{cookie:'k4_activity_ok=1'},{verified:true}]) {
  assert.equal(shouldPersistAnalyticsEvent(request(overrides),'page_view',context),true);
}
for(const attribution of [{entryReferrer:'https://www.google.com/'},{referrer:'https://www.k4studios.com/'},
  {utmSource:'newsletter'},{pagePath:'/admin/test'}]) {
  assert.equal(shouldPersistAnalyticsEvent(request(),'page_view',{...context,...attribution}),true);
}
for(const missedPage of ['/Blog/test','/Art-of-the-West','/','/Videos/whos-playing-whom',
  '/Guides/new-topic','/future-content/deep/another-page']) {
  assert.equal(shouldPersistAnalyticsEvent(request(),'page_view',{pagePath:missedPage}),false,'The same crawl on an article/landing page must also be excluded');
  assert.equal(buildV3RollupBatch([{...row,page:missedPage}]).accepted,0);
  assert.equal(buildV3RollupBatch([{...row,page:missedPage,document_referrer:'https://www.google.com/'}]).accepted,1);
}
for(const privatePath of ['/admin/test','/api/data','/__k4stats','/_state','/_astro/test.js','/track','/edge-event','//example.com/page']) {
  assert.equal(isObservedLinuxHomepageCrawl({...row,page:privatePath}),false,'Public-content signature must not classify internal/private paths');
}
for(const event of ['order_clicked','native_cart_add','native_order_complete']) {
  assert.equal(shouldPersistAnalyticsEvent(request(),event,context),true);
  assert.equal(buildV3RollupBatch([{...row,event_type:event}]).accepted,1);
}
const rejected=buildV3RollupBatch([row,{...row,id:2,event_type:'chapter_view'},
  {...row,id:3,event_type:'page_engagement'}]);
assert.equal(rejected.lastRawEventId,3,'Excluded rows still advance the cursor');
for(const field of ['daily','dimensions','sessions','visitors','images','imageGeography']) {
  assert.equal(rejected[field].length,0,field);
}
for(const evidence of [{document_referrer:'https://www.k4studios.com/'},
  {entry_referrer:'https://www.google.com/'},{utm_source:'newsletter'},{ua:ua.replace('Linux','Windows')}]) {
  assert.equal(buildV3RollupBatch([{...row,...evidence}]).accepted,1);
}
const followup={...row,id:2,event_type:'chapter_view',target_id:'i-example',previous_page:page};
assert.equal(shouldPersistAnalyticsEvent(request(),'chapter_view',{...context,previousPage:page}),false,
  'A later previous_page value must not bypass the same crawl signature');
for(const separateBatch of [[row],[followup]]){
  const filtered=buildV3RollupBatch(separateBatch);
  assert.equal(filtered.visitors.length,0,'Separate cursor batches must not recreate the excluded visitor');
  assert.equal(filtered.images.length,0,'Excluded page load and later chapter must be filtered consistently');
}
let statements=0;
const req=new Request('https://edge.k4studios.com/__k4e',{method:'POST',
  headers:{'Content-Type':'application/json','User-Agent':ua,Referer:'https://www.k4studios.com/',Origin:'https://www.k4studios.com'},
  body:JSON.stringify({event:'page_view',page_path:page,session_id:'crawl-session',visitor_id:'crawl-visitor'})});
Object.defineProperty(req,'cf',{value:request().cf});
const response=await worker.fetch(req,{DB:{prepare(){statements++;throw Error('Unexpected database access');}}},{waitUntil(){}});
assert.equal(response.status,204);
assert.equal(statements,0,'The production collector refuses the crawl before any DB statement');
const chapterReq=new Request('https://edge.k4studios.com/__k4e',{method:'POST',headers:req.headers,
  body:JSON.stringify({event:'chapter_view',image_id:'i-example',page_path:page,previous_page:page,
    session_id:'crawl-session',visitor_id:'crawl-visitor'})});
Object.defineProperty(chapterReq,'cf',{value:request().cf});
assert.equal((await worker.fetch(chapterReq,{DB:{prepare(){statements++;throw Error('Unexpected database access');}}},{waitUntil(){}})).status,204);
assert.equal(statements,0,'The actual collector must also refuse follow-up chapter writes');
console.log('December crawl checks passed: actual collector zero DB access, projection cursor, attribution and commerce boundaries.');
