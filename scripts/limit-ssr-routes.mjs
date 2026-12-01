import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';

// The adapter's default /* function path also sends random dead URLs to SSR.
// Admit only real dynamic application routes; everything else uses CDN 404.html.
export function explicitFunctionPaths(routes) {
  const paths=new Set();
  for(const row of routes){
    const data=row.routeData||row;
    if(data.prerender!==false||!data.component?.startsWith('src/pages/'))continue;
    assert.ok(!data.component.includes('[...'),'A catch-all cannot be a serverless route: '+data.component);
    const sourcePath='/'+data.component.slice('src/pages/'.length).replace(/\.(astro|ts|js)$/,'').replace(/\/index$/,'');
    for(const route of [data.route,sourcePath]) {
      assert.ok(route&&!route.includes('*'),'Unbounded serverless path');
      paths.add(route.replace(/\[([^\]]+)\]/g,':$1'));
    }
  }
  return [...paths].sort();
}

export async function limitSSRRoutes(root=process.cwd()) {
  const buildDir=path.join(root,'.netlify/build');
  const filename=fs.readdirSync(buildDir).find(name=>/^manifest_.*\.mjs$/.test(name));
  assert.ok(filename,'Astro server manifest is missing');
  const {manifest}=await import(pathToFileURL(path.join(buildDir,filename)).href);
  const paths=explicitFunctionPaths(manifest.routes);
  assert.ok(paths.length,'Expected the existing cart and administrative endpoints');
  let patched=0;
  for(const entry of ['.netlify/v1/functions/ssr/ssr.mjs','.netlify/functions-internal/ssr/ssr.mjs','.netlify/functions-internal/ssr.mjs']) {
    const file=path.join(root,entry);if(!fs.existsSync(file))continue;
    const source=fs.readFileSync(file,'utf8');
    if(!/path:\s*['"]\/\*['"]/.test(source))continue;
    fs.writeFileSync(file,source.replace(/path:\s*['"]\/\*['"]/, 'path: '+JSON.stringify(paths)));
    patched++;
  }
  assert.ok(patched,'Expected to replace the adapter catch-all exactly once per artifact');
  const publicDir=path.join(root,'dist');
  if(!fs.existsSync(path.join(publicDir,'404.html')))fs.copyFileSync(path.join(publicDir,'404/index.html'),path.join(publicDir,'404.html'));
  const result={generatedAt:new Date().toISOString(),paths,unusedSystemEndpointsRouted:false,unmatchedURLs:'CDN 404.html',patched};
  fs.writeFileSync(path.join(root,'.netlify/ssr-routing-budget.json'),JSON.stringify(result,null,2)+'\n');
  console.log('[serverless-routing] '+paths.length+' explicit paths; no catch-all; unmatched URLs use static 404.html');
  return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await limitSSRRoutes();
