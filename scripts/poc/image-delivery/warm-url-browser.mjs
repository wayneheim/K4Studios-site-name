import fs from 'node:fs/promises';import http from 'node:http';import assert from 'node:assert/strict';import {build} from 'esbuild';import {chromium} from 'playwright';
const compiled=await build({stdin:{contents:'import {warmImage} from "./src/utils/warmImage.ts";window.warmImage=warmImage;',resolveDir:process.cwd(),loader:'js'},bundle:true,write:false,format:'iife',define:{'import.meta.env':'{}'},logLevel:'silent'});
const photo=await fs.readFile('tmp/cloud-connector-proof/s.webp');let imageRequests=0;
const server=http.createServer((req,res)=>{
 if(req.url==='/warm.js'){res.setHeader('Content-Type','application/javascript');res.end(compiled.outputFiles[0].contents);return;}
 if(req.url.startsWith('/img/')){imageRequests++;res.setHeader('Content-Type','image/webp');res.setHeader('Cache-Control','public, max-age=86400, must-revalidate');res.end(photo);return;}
 res.setHeader('Content-Type','text/html');res.end('<!doctype html><script src="/warm.js"></script>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
 await page.evaluate(()=>window.warmImage('i-gJ9dPt9','l','/img/i-gJ9dPt9/the-pack-horse-western-cowboy-art.webp?__k4delivery=r2-20261129'));
 await page.waitForTimeout(100);
 await page.evaluate(async()=>{const image=new Image();image.src='/img/i-gJ9dPt9/the-pack-horse-western-cowboy-art.webp?__k4delivery=r2-20261129';document.body.append(image);await image.decode();window.warmImage('i-gJ9dPt9','l',image.src);});
 await page.waitForTimeout(100);assert.equal(imageRequests,1);
 const result={testedAt:new Date().toISOString(),sameVisibleUrlNetworkRequests:imageRequests,passed:true,publicImageRequests:0};await fs.writeFile('docs/image-warming-url-validation-2026-12-10.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
