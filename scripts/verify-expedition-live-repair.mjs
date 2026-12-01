import fs from 'node:fs';
import assert from 'node:assert/strict';
const testSite=process.argv.includes('--test');
const origin=testSite?'https://image-r2-test-20261130--k4studios.netlify.app':'https://www.k4studios.com';
const rows=[];
for(const slug of ['echoes-of-the-west-2026','fiddlers-green-2026','obv-wild-west-2026']){
 const route='/Other/Expeditions/'+slug,response=await fetch(origin+route,{headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(45000)}),html=await response.text();
 const row={route,status:response.status,galleryConnected:html.includes('Gallery connected'),missingKey:html.includes('SMUGMUG_API_KEY is missing'),photoCards:(html.match(/class="[^"]*\bimage-card\b[^" ]*"/g)||[]).length};
 rows.push(row);
}
const passed=rows.every(row=>row.status===200&&row.galleryConnected&&!row.missingKey&&row.photoCards===24);
fs.writeFileSync('docs/expedition-'+(testSite?'test':'live')+'-repair-verification-2026-11-30.json',JSON.stringify({checkedAt:new Date().toISOString(),origin,passed,rows},null,2)+'\n');console.log(JSON.stringify({passed,rows},null,2));assert.ok(passed,'Review Expedition response evidence');
