// Local-only owner authorization. Never logs API keys, tokens, or API bodies.
// Usage: node scripts/authorize-smugmug-owner.mjs
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = fileURLToPath(new URL('../', import.meta.url));
const credentialFile = path.join(root, 'tmp', 'smugmug-owner-auth.json');
const oauthOrigin = 'https://api.smugmug.com/services/oauth/1.0a/';
const encode = value => encodeURIComponent(String(value)).replace(/[!'()*]/g,
  char => '%' + char.charCodeAt(0).toString(16).toUpperCase());
const escape = value => String(value).replace(/[&<>"']/g,
  char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function createOAuthHeader(method, input, key, secret, options = {}) {
  const url = new URL(input);
  const oauth = {
    oauth_consumer_key: key,
    oauth_nonce: options.nonce ?? crypto.randomBytes(24).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: options.timestamp ?? String(Math.floor(Date.now() / 1000)),
    oauth_version: '1.0',
    ...(options.token ? { oauth_token: options.token } : {}),
    ...options.extra,
  };
  const pairs = [...url.searchParams, ...Object.entries(oauth)]
    .map(([key, value]) => [encode(key), encode(value)])
    .sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
  const normalized = pairs.map(pair => pair.join('=')).join('&');
  const base = [method.toUpperCase(), url.origin + url.pathname, normalized].map(encode).join('&');
  oauth.oauth_signature = crypto.createHmac('sha1', encode(secret) + '&' + encode(options.tokenSecret ?? ''))
    .update(base).digest('base64');
  return 'OAuth ' + Object.entries(oauth).map(([key, value]) => `${encode(key)}="${encode(value)}"`).join(', ');
}

async function main() {
  const env = {};
  for (const name of ['.env', '.env.local']) {
    const filename = path.join(root, name);
    if (fs.existsSync(filename)) Object.assign(env, dotenv.parse(fs.readFileSync(filename)));
  }
  Object.assign(env, process.env);
  const key = env.SMUGMUG_API_KEY?.trim();
  const secret = env.SMUGMUG_API_SECRET?.trim();
  if (!key || !secret) throw new Error('Local SmugMug app credentials are missing.');
  const port = Number(process.env.K4_SMUGMUG_AUTH_PORT || 4338);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid local port.');
  const localOrigin = `http://127.0.0.1:${port}`;
  const csrf = crypto.randomBytes(32).toString('hex');
  let pending;
  let busy = false;
  let complete = false;

  async function signedGet(url, options = {}, accept = 'application/x-www-form-urlencoded') {
    const response = await fetch(url, {
      headers: { Authorization: createOAuthHeader('GET', url, key, secret, options), Accept: accept },
      signal: AbortSignal.timeout(25000), redirect: 'error',
    });
    if (!response.ok) throw new Error(`SmugMug authorization returned HTTP ${response.status}.`);
    return response;
  }

  function render(response, message = '', status = 200) {
    const start = `<form method="post" action="/authorize" target="_blank" rel="noopener"><input type="hidden" name="csrf" value="${csrf}"><button>1. Open SmugMug authorization</button></form>`;
    const finish = `<h2>2. Enter the verification code</h2><p>After approving access in SmugMug, return here and enter its six-digit code.</p><form method="post" action="/complete"><input type="hidden" name="csrf" value="${csrf}"><label>SmugMug code <input name="verifier" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autocomplete="off"></label> <button>Complete connection</button></form>`;
    response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect SmugMug</title><style>body{font:18px system-ui;max-width:680px;margin:50px auto;padding:20px;line-height:1.6}button,input{font:inherit;padding:10px}input[name=verifier]{width:120px}aside{background:#eee;padding:16px}</style><h1>Connect SmugMug</h1><p>Authorize your existing K4 app to read your owner-accessible photos. Requested access: <strong>Full</strong>. Permission: <strong>Read</strong>. Gallery visibility and public size limits stay unchanged.</p>${message ? `<aside role="status">${escape(message)}</aside>` : ''}${complete ? '<p><strong>Connected.</strong> Tell Codex the connection is complete. Wait for a before snapshot before republishing the test image.</p>' : start + finish}<p>This local tool does not upload, replace, or delete photos. Credentials stay on this computer and are never displayed.</p></html>`);
  }

  const server = http.createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'same-origin');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://api.smugmug.com; frame-ancestors 'none'; base-uri 'none'");
    if (request.headers.host !== `127.0.0.1:${port}`) {
      response.writeHead(403); response.end('Use the provided local address.'); return;
    }
    if (request.method === 'GET' && request.url === '/') {
      render(response); return;
    }
    if (request.method !== 'POST' || !['/authorize', '/complete'].includes(request.url)) {
      response.writeHead(404); response.end('Not found.'); return;
    }
    if (request.headers.origin !== localOrigin ||
        !request.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) {
      response.writeHead(403); response.end('Open the local page to continue.'); return;
    }
    let ownsLock = false;
    try {
      let body = '';
      for await (const chunk of request) {
        body += chunk;
        if (Buffer.byteLength(body) > 2048) throw new Error('Form is too large.');
      }
      const form = new URLSearchParams(body);
      if (form.get('csrf') !== csrf) {
        response.writeHead(403); response.end('Reload the local page.'); return;
      }
      if (busy) { render(response, 'An authorization request is already running.', 409); return; }
      if (complete) { render(response); return; }
      busy = true;
      ownsLock = true;
      if (request.url === '/authorize') {
        const result = await signedGet(oauthOrigin + 'getRequestToken', { extra: { oauth_callback: 'oob' } });
        const values = new URLSearchParams(await result.text());
        const token = values.get('oauth_token');
        const tokenSecret = values.get('oauth_token_secret');
        if (!token || !tokenSecret) throw new Error('SmugMug did not return a request token.');
        pending = { token, tokenSecret, createdAt: Date.now() };
        const url = new URL(oauthOrigin + 'authorize');
        url.search = new URLSearchParams({ oauth_token: token, Access: 'Full', Permissions: 'Read' });
        response.writeHead(303, { Location: url.href });
        response.end();
      } else {
        if (!pending || Date.now() - pending.createdAt >= 5 * 60000) {
          pending = undefined;
          throw new Error('The authorization request expired. Start again with step 1.');
        }
        const verifier = form.get('verifier')?.trim();
        if (!/^\d{6}$/.test(verifier || '')) throw new Error('Enter the six-digit SmugMug code.');
        const result = await signedGet(oauthOrigin + 'getAccessToken', {
          ...pending, extra: { oauth_verifier: verifier },
        });
        const values = new URLSearchParams(await result.text());
        const token = values.get('oauth_token');
        const tokenSecret = values.get('oauth_token_secret');
        pending = undefined;
        if (!token || !tokenSecret) throw new Error('SmugMug did not return an access token. Start again.');
        const identity = await signedGet('https://api.smugmug.com/api/v2!authuser',
          { token, tokenSecret }, 'application/json');
        const data = await identity.json();
        if (data.Code !== 200 || !data.Response?.User?.Uri) {
          throw new Error('Owner identity could not be verified. Start again.');
        }
        fs.mkdirSync(path.dirname(credentialFile), { recursive: true });
        // Exclusive create: never overwrite an existing owner credential file.
        fs.writeFileSync(credentialFile, JSON.stringify({
          SMUGMUG_ACCESS_TOKEN: token, SMUGMUG_ACCESS_TOKEN_SECRET: tokenSecret,
          authorizedAt: new Date().toISOString(), requestedAccess: 'Full', requestedPermissions: 'Read',
          userUri: data.Response.User.Uri,
        }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
        complete = true;
        console.log('SmugMug owner connection complete; credentials saved locally in ignored tmp storage.');
        render(response, 'Owner access verified. Connection complete.');
      }
    } catch (error) {
      // Only our own bounded error messages are shown; never serialize upstream bodies/errors.
      const safe = /^(SmugMug authorization returned HTTP \d+\.|SmugMug did not return .*|Owner identity could not .*|The authorization request expired\..*|Enter the six-digit .*|Form is too large\.)$/.test(error.message)
        ? error.message : error.code === 'EEXIST'
          ? 'A saved owner credential file already exists. Ask Codex to verify it.'
          : 'Connection could not be completed. Return here and start again.';
      render(response, safe, 400);
    } finally {
      if (ownsLock) busy = false;
    }
  });
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;
  server.on('error', () => { console.error('Local authorization server could not start.'); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`SmugMug authorization ready: ${localOrigin}/`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => { console.error('Could not start authorization; check local app credentials.'); process.exitCode = 1; });
}
