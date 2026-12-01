import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
const live=process.argv.includes('--live'),origin=live?'https://www.k4studios.com':'https://function-budget-remainder-20261130--k4studios.netlify.app';
const prepared=JSON.parse(fs.readFileSync('docs/function-budget-remainder-prepared-2026-11-30.json')),rows=[];
for(const [route,status] of [['/pricingConfig.json',200],['/data/engrainedData.json',200],['/budget-dead-url-check-20261130',404],['/Galleries/Unknown/i-NoSuch123',404],['/Galleries/Fine-Art-Photography/Architecture/Gallery/i-2NT6fPf',200],['/Photography-Galleries/Unknown/i-2NT6fPf',301],['/order-confirmation',200],['/admin/GalleryEditor',200],['/Galleries/Test/i-budgetUnknown-sketch',301],['/internal/merchant-sketch/test',410]]){
 const r=await fetch(origin+route,{redirect:'manual',signal:AbortSignal.timeout(30000)}),body=await r.text();
 const row={route,status:r.status,cacheControl:r.headers.get('cache-control'),cacheStatus:r.headers.get('cache-status'),location:r.headers.get('location'),bytes:body.length};rows.push(row);
 if(live&&route.startsWith('/admin/')&&r.status===403&&r.headers.get('cf-ray')){
  const deployed=JSON.parse(fs.readFileSync('docs/function-budget-remainder-deployment-2026-11-30.json'));const direct=await fetch(deployed.deploy_url+route);assert.equal(direct.status,200);row.adminShellAtOrigin=200;row.publicCloudflareProtection=403;
 }else assert.equal(r.status,status,route);
 if(route==='/data/engrainedData.json')assert.deepEqual(JSON.parse(body),JSON.parse(fs.readFileSync(path.join(prepared.stage,'dist/data/engrainedData.json'))));
 if(route==='/pricingConfig.json')assert.deepEqual(JSON.parse(body),JSON.parse(fs.readFileSync(path.join(prepared.stage,'dist/pricingConfig.json'))));
 if(route==='/order-confirmation')assert.ok(body.includes('/_astro/function-budget-v1/'));
 if(status===301)assert.equal(new URL(row.location,origin).pathname,route.includes('-sketch')?'/Galleries/Test/i-budgetUnknown':'/Galleries/Fine-Art-Photography/Architecture/Gallery/i-2NT6fPf');
}
const pricingModule='/_astro/function-budget-v1/seriesDefinitions.7dTVLe8M.js',r=await fetch(origin+pricingModule);assert.equal(r.status,200);const js=await r.text();assert.ok(js.includes('/pricingConfig.json'));assert.ok(js.includes('/admin'));
fs.writeFileSync('docs/function-budget-remainder-'+(live?'hosted':'draft-check')+'-2026-11-30.json',JSON.stringify({checkedAt:new Date().toISOString(),origin,passed:true,rows,remainingSSR:prepared.remainingSSR,limitation:'Physical files and explicit SSR path allowlist establish serving behavior; sampled provider logs are a separate check.'},null,2)+'\n');
console.log(JSON.stringify({passed:true,origin,rows}));
