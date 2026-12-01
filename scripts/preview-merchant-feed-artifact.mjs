// Loopback-only static artifact QA, with one explicit local SSR smoke route.
// No hosted site requests or remote Netlify function invocations are made.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const checkout = path.resolve(process.argv[2] || 'tmp/merchant-feed-flip-preview');
const dist = path.join(checkout,'dist');
const port = Number(process.env.MERCHANT_PREVIEW_PORT || 4342);
const origin = 'http://127.0.0.1:' + port;
const localSsrPaths = new Set(['/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color/all', ...JSON.parse(process.env.LOCAL_ARTIFACT_SSR_PATHS || '[]')]);
const stats = { staticRequests:0, localSsrRequests:0, blockedExternalRequests:0 };
const originalFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
  if (url.origin !== origin) { stats.blockedExternalRequests++; throw Error('External request disabled during local Merchant QA'); }
  return originalFetch(input,init);
};
const ssr = (await import(pathToFileURL(path.join(checkout,'.netlify/v1/functions/ssr/ssr.mjs')).href)).default;
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.xml':'application/xml','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.woff':'font/woff','.ico':'image/x-icon','.txt':'text/plain'};
const placeholder='<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="100%" height="100%" fill="#eae7df"/><text x="50%" y="50%" text-anchor="middle" fill="#5b554b">Local layout preview</text></svg>';
http.createServer(async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+port){res.writeHead(403);res.end();return;}
  const url=new URL(req.url,origin);
  if(url.pathname==='/__merchant-health'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(stats));return;}
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
  if(url.pathname.startsWith('/img/')){res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store'});res.end(req.method==='HEAD'?undefined:placeholder);return;}
  let filename=path.resolve(dist,'.'+decodeURIComponent(url.pathname));
  if(filename!==dist&&!filename.startsWith(dist+path.sep)){res.writeHead(403);res.end();return;}
  try {
    if(fs.existsSync(filename)&&fs.statSync(filename).isDirectory())filename=path.join(filename,'index.html');
    else if(!fs.existsSync(filename)&&!path.extname(filename))filename=path.join(filename,'index.html');
    if(fs.existsSync(filename)&&fs.statSync(filename).isFile()){
      stats.staticRequests++;res.writeHead(200,{'Content-Type':mime[path.extname(filename)]||'application/octet-stream','Cache-Control':url.pathname.startsWith('/jumpbar/')?'public, max-age=31536000, immutable':'no-store','X-K4-Local-Delivery':'static'});
      if(req.method==='HEAD')res.end();else fs.createReadStream(filename).pipe(res);return;
    }
    if(localSsrPaths.has(url.pathname)){
      stats.localSsrRequests++;
      const response=await ssr(new Request(url,{method:req.method,headers:req.headers}),{ip:'127.0.0.1',requestId:'local-merchant-qa',site:{id:'local-preview',url:origin},deploy:{id:'local-preview',context:'dev'}});
      res.writeHead(response.status,{...Object.fromEntries(response.headers),'X-K4-Local-Delivery':'local-ssr'});res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    res.writeHead(404,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end('{"error":"Not present in local artifact"}');
  }catch(error){console.error('Local artifact rendering failed:',error?.stack||error);res.writeHead(500,{'Content-Type':'application/json'});res.end('{"error":"Local artifact rendering failed"}');}
}).listen(port,'127.0.0.1',()=>console.log('Merchant artifact preview: '+origin));
