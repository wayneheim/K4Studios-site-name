import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {parse} from 'parse5';
import {fileURLToPath} from 'node:url';
export function auditPromotionalImages(root=process.cwd()){
 const routes=JSON.parse(fs.readFileSync(path.join(root,'src/data/artworkRoutes.generated.json')));
 const history=JSON.parse(fs.readFileSync(path.join(root,'src/data/artworkRouteHistory.json')));
 const failures=[];let pages=0,images=0;
 function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name),relative=path.relative(path.join(root,'dist'),file).replaceAll('\\','/');
  if(entry.isDirectory()){if(!/^Other\/(?:Archive|Expeditions|Photo-Shoots|Show|Stories)(?:\/|$)|^admin(?:\/|$)/i.test(relative))walk(file);}
  else if(file.endsWith('.html')&&!/\/i-[A-Za-z0-9]+\/index\.html$/.test(relative))check(file,relative);
 }}
 function check(file,relative){pages++;const doc=parse(fs.readFileSync(file,'utf8'));
  function visit(node){if(node.tagName==='img'){
   const attrs=Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));
   const id=(attrs.src||attrs['data-src']||'').match(/\/(?:img|images)\/(i-[A-Za-z0-9]+)/)?.[1];
   if(id&&history.routesById[id]){images++;if(!routes.byId[id]||routes.byId[id].archived)failures.push({file:relative,id,reason:'Archived or hidden curated artwork used as a promotional image'});}
  }for(const child of node.childNodes||[])visit(child);}
  visit(doc);
 }
 walk(path.join(root,'dist'));
 const report={checkedAt:new Date().toISOString(),passed:failures.length===0,pages,images,failures};
 fs.writeFileSync(path.join(root,'.netlify/promotional-output-audit.json'),JSON.stringify(report,null,2)+'\n');
 assert.ok(report.passed,'Promotional images must be current visible curated artwork; see .netlify/promotional-output-audit.json');
 console.log('[promotional-image-audit] '+pages+' pages; '+images+' curated image placements; passed.');return report;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))auditPromotionalImages();
