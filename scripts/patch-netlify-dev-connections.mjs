import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Local CLI workaround: a browser resetting an upgraded/proxied connection must
// close that socket without terminating Netlify Dev. No production code changes.
const target = new URL('../node_modules/netlify-cli/dist/utils/proxy.js', import.meta.url);
export function patchNetlifyDevProxy(input) {
 let source = input;
 const marker = '// K4 local dev: handle reset client sockets.';
 if (!source.includes(marker)) {
  const anchor = "    primaryServer.on('upgrade', onUpgrade);";
  if (source.split(anchor).length !== 2) {
    throw new Error('Netlify Dev proxy changed; review the local connection workaround before starting.');
  }
  const replacement = `    ${marker}
    primaryServer.on('connection', (socket) => {
        socket.on('error', (error) => {
            log(NETLIFYDEVWARN, 'Client connection closed: ' + (error.code || error.message));
            socket.destroy();
        });
    });
${anchor}`;
  source = source.replace(anchor, replacement);
 }
 const imageMarker = '// K4 local dev: persistent image cache before redirects.';
 if (!source.includes(imageMarker)) {
  const anchor = 'const onRequest = async ({ api, edgeFunctionsProxy, env, functionsRegistry, functionsServer, imageProxy, proxy, rewriter, serverHandler, settings, siteInfo, }, req, res) => {';
  if (source.split(anchor).length !== 2) throw Error('Netlify Dev proxy changed; image-cache hook was not installed');
  source = source.replace(anchor, `${anchor}
    ${imageMarker}
    const k4Cache = globalThis[Symbol.for('k4:development-image-cache')];
    if (k4Cache && await k4Cache(req, res)) return;`);
 }
 return source;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 const original = fs.readFileSync(target, 'utf8');
 const patched = patchNetlifyDevProxy(original);
 if (patched !== original) { fs.writeFileSync(target, patched); console.log('[dev] Installed local connection/image-cache hooks.'); }
}
