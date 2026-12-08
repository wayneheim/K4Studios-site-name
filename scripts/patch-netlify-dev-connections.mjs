import fs from 'node:fs';

// Local CLI workaround: a browser resetting an upgraded/proxied connection must
// close that socket without terminating Netlify Dev. No production code changes.
const target = new URL('../node_modules/netlify-cli/dist/utils/proxy.js', import.meta.url);
const marker = '// K4 local dev: handle reset client sockets.';
const source = fs.readFileSync(target, 'utf8');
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
  fs.writeFileSync(target, source.replace(anchor, replacement));
  console.log('[dev] Installed Netlify client-connection error handler.');
}
