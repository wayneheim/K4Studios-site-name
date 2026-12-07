// Loopback-only static preview. No functions, external APIs, or SSR rendering.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { output } from './models.mjs';
import { legacyPrintRedirect } from '../../../src/lib/commerce/sharedProductGroup.mjs';
const directory = process.env.K4_BROWSER_ARTIFACT ? path.resolve(process.env.K4_BROWSER_ARTIFACT) : path.join(output, 'dist');
if (!fs.existsSync(directory)) throw Error('Run node scripts/poc/shared-products/build.mjs first.');
const rules = new Map(fs.readFileSync(path.join(output, 'redirects-proposal.txt'), 'utf8').trim().split('\n').map(line => {
  const [from, to] = line.split(' '); return [from, new URL(to, 'http://localhost').pathname];
}));
const port = Number(process.env.K4_PROOF_PORT || 4348);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
export const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (rules.has(url.pathname)) {
    response.writeHead(302, { location: legacyPrintRedirect(url.href, rules.get(url.pathname)) }).end(); return;
  }
  const cachedPhoto = url.pathname.match(/^\/img\/(i-[A-Za-z0-9]+)\//);
  if (cachedPhoto) {
    const photo = path.join(output, 'photos', cachedPhoto[1] + '.jpg');
    if (fs.existsSync(photo)) {
      response.writeHead(200, {'content-type': 'image/jpeg'});
      fs.createReadStream(photo).pipe(response); return;
    }
    // The manual preview may show other fixture photographs. Reuse their
    // existing public image delivery route without a new local/production API.
    response.writeHead(302, {location: 'https://www.k4studios.com' + url.pathname + url.search}).end(); return;
  }
  let file = path.resolve(directory, '.' + decodeURIComponent(url.pathname));
  if (file !== directory && !file.startsWith(directory + path.sep)) { response.writeHead(400).end(); return; }
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.statSync(file).isFile()) throw Error();
    response.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  } catch { response.writeHead(404).end(); }
}).listen(port, '127.0.0.1', () => console.log(`Local static proof: http://127.0.0.1:${server.address().port}/`));
