// Three HTTP reads only. Never crawl the hosted catalog or execute browser scripts.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {listMerchantLandingVariants} from '../src/data/commerce/merchantInventory.js';
const folder='docs/merchant-feed-flip-2026-11-30/';
const deployment=JSON.parse(fs.readFileSync(folder+'draft-deployment.json','utf8'));
const origin=new URL(deployment.deploy_url).origin;
assert.ok(origin.endsWith('--k4studios.netlify.app'),'Expected an immutable draft deployment URL');
const bridge=JSON.parse(fs.readFileSync('src/data/commerce/legacySketchPaths.generated.json','utf8')).paths[0];
const variant=listMerchantLandingVariants().find(v=>v.image.id==='i-C5ZGjMH'&&v.offer.price===150);
const results=[];
for(const [kind,pathname] of [['legacy-static',bridge],['variant-static',new URL(variant.offer.link).pathname],['homepage','/']]){
  const response=await fetch(origin+pathname,{redirect:'manual'});
  const html=await response.text();
  assert.equal(response.status,200,kind+' HTTP status');
  assert.ok(html.includes('<html')&&html.includes('</html>'),kind+' complete HTML');
  if(kind==='legacy-static'){
    assert.equal(response.headers.get('x-k4-merchant-transport'),'static-bridge');
    assert.match(html,/data-k4-schema="sketch-product"/);
  }
  if(kind==='variant-static'){
    assert.ok(html.includes(variant.productKey));
    assert.match(html,/"price":150(?:\.0+)?[,}]/);
    assert.doesNotMatch(html,/data-k4-merchant-variant-selector|data-k4-merchant-offer-select|data-k4-order-selected-print|data-k4-selected-product/);
    assert.match(html,/<button\b[^>]*data-cart-btn[^>]*>\s*Order\s*<\/button>/i);
  }
  results.push({kind,path:pathname,status:response.status,bytes:Buffer.byteLength(html),transport:response.headers.get('x-k4-merchant-transport'),robots:response.headers.get('x-robots-tag'),cacheControl:response.headers.get('cache-control'),requestId:response.headers.get('x-nf-request-id')});
}
const evidence={checkedAt:new Date().toISOString(),origin,requestCount:results.length,browserCrawl:false,uiMode:'normal-cart',merchantSubmissionReady:false,results,passed:true};
fs.writeFileSync(folder+'draft-delivery-verification.json',JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence,null,2));
