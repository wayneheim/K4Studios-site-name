// Read-only OAuth verification and replacement-test snapshots. No raw API bodies or secrets logged.
// node scripts/inspect-smugmug-owner.mjs [i-ImageKey] [snapshot-label]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import sharp from 'sharp';
import { createOAuthHeader } from './authorize-smugmug-owner.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'tmp', 'smugmug-owner-tests');
const env = {};
for (const name of ['.env', '.env.local']) {
  const filename = path.join(root, name);
  if (fs.existsSync(filename)) Object.assign(env, dotenv.parse(fs.readFileSync(filename)));
}
Object.assign(env, process.env);
const credentials = JSON.parse(fs.readFileSync(path.join(root, 'tmp', 'smugmug-owner-auth.json'), 'utf8'));
const key = (process.argv[2] || 'ncFcHDM').replace(/^i-/, '');
const label = process.argv[3] || 'verification';
let stage = 'owner identity';

export function auth(url, method = 'GET') {
  return createOAuthHeader(method, url, env.SMUGMUG_API_KEY, env.SMUGMUG_API_SECRET, {
    token: credentials.SMUGMUG_ACCESS_TOKEN, tokenSecret: credentials.SMUGMUG_ACCESS_TOKEN_SECRET,
  });
}
function safeHeaders(response) {
  return Object.fromEntries([...response.headers].filter(([name]) =>
    /^(x-ratelimit-.*|retry-after|cache-control|date|last-modified|etag|content-type|content-length)$/.test(name)));
}
export async function api(uri, owner = true, query = {}) {
  let url = new URL(uri, 'https://api.smugmug.com');
  if (url.origin !== 'https://api.smugmug.com') throw new Error('Unexpected API origin.');
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  if (!owner) url.searchParams.set('APIKey', env.SMUGMUG_API_KEY);
  let response;
  for (let attempt = 0; attempt < 5; attempt++) {
    for (let transient = 0; transient < 5; transient++) {
      try {
        response = await fetch(url, {
          headers: { Accept: 'application/json', ...(owner ? { Authorization: auth(url) } : {}) },
          signal: AbortSignal.timeout(30000), redirect: 'manual',
        });
      } catch (error) {
        if (transient === 4) throw error;
        await new Promise(resolve=>setTimeout(resolve,Math.min(30,2**transient)*1000));
        continue;
      }
      if (![429,500,502,503,504].includes(response.status)||transient===4) break;
      const retryAfter=response.headers.get('retry-after');
      const seconds=Number(retryAfter)||Math.max(0,(Date.parse(retryAfter)-Date.now())/1000)||2**(transient+1);
      await response.body?.cancel();
      await new Promise(resolve=>setTimeout(resolve,Math.min(300,Math.max(1,seconds))*1000));
    }
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const next = new URL(response.headers.get('location'), url);
    if (next.origin !== 'https://api.smugmug.com') throw new Error('Unexpected API origin.');
    url = next;
  }
  if (!response.ok) throw new Error(`API HTTP ${response.status}`);
  const body = await response.json();
  if (body.Code !== 200) throw new Error(`API code ${Number(body.Code) || 'unknown'}`);
  return { body, headers: safeHeaders(response) };
}
const uri = value => typeof value === 'string' ? value : value?.Uri;

async function main() {
  if (!/^[A-Za-z0-9]+$/.test(key) || !/^[a-zA-Z0-9_-]+$/.test(label)) throw new Error('Invalid image key or snapshot label.');
  const identity = await api('/api/v2!authuser');
  if (identity.body.Response?.User?.Uri !== credentials.userUri) throw new Error('Owner identity mismatch.');
  stage = 'image metadata';
  const imageResult = await api(`/api/v2/image/${key}`, true, { _verbosity: 3 });
  const image = imageResult.body.Response.Image;
  if (!image || image.ImageKey !== key) throw new Error('Unexpected image record.');
  const detailUri = uri(image.Uris?.ImageSizeDetails);
  if (!detailUri) throw new Error('No image size details link.');
  stage = 'owner size metadata';
  const ownerSizes = await api(detailUri);
  stage = 'public size metadata';
  const publicSizes = await api(detailUri, false);
  let x2Discovery = 'size list';
  if (!ownerSizes.body.Response.ImageSizeDetails.ImageSizeX2Large) {
    stage = 'explicit X2 metadata';
    const explicit = await api(image.Uri + '!sizex2large');
    ownerSizes.body.Response.ImageSizeDetails.ImageSizeX2Large = explicit.body.Response.ImageSizeX2Large;
    x2Discovery = 'explicit X2 endpoint; size list omitted it';
  }
  const sizeMap = result => Object.fromEntries(Object.entries(result.body.Response?.ImageSizeDetails || {})
    .filter(([name, data]) => /^ImageSize/.test(name) && data && typeof data === 'object')
    .map(([name, data]) => [name, {
      width: data.Width, height: data.Height, watermarked: data.Watermarked, usable: data.Usable,
      hasUrl: typeof data.Url === 'string',
      sourceUrlSha256: data.Url ? crypto.createHash('sha256').update(data.Url).digest('hex') : null,
    }]));
  const report = {
    observedAt: new Date().toISOString(), imageKey: `i-${key}`, label,
    ownerVerified: true, x2Discovery,
    freshness: Object.fromEntries(Object.entries(image).filter(([name, value]) =>
      /date|time|updated|serial|md5/i.test(name) && (value === null || typeof value !== 'object'))),
    ownerSizes: sizeMap(ownerSizes), publicSizes: sizeMap(publicSizes),
    apiHeaders: imageResult.headers,
  };
  report.downloads = {};
  for (const name of ['ImageSizeSmall', 'ImageSizeMedium', 'ImageSizeLarge', 'ImageSizeXLarge', 'ImageSizeX2Large']) {
    const derivative = ownerSizes.body.Response?.ImageSizeDetails?.[name];
    if (!derivative?.Url) continue;
    stage = `${name} download`;
    const url = new URL(derivative.Url);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.smugmug.com')) throw new Error('Unexpected image origin.');
    const response = await fetch(url, { headers: { Accept: 'image/jpeg', 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(30000), redirect: 'error' });
    const buffer = Buffer.from(await response.arrayBuffer());
    const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
    const decoded = jpeg ? await sharp(buffer).metadata() : {};
    report.downloads[name] = { status: response.status, bytes: buffer.length, jpeg,
      width: decoded.width, height: decoded.height,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'), headers: safeHeaders(response) };
    if (!response.ok || !jpeg) throw new Error(`Display derivative HTTP ${response.status}`);
    if (decoded.width !== derivative.Width || decoded.height !== derivative.Height) {
      throw new Error('Display dimensions do not match requested size.');
    }
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, `${key}-${label}-${name}.jpg`), buffer, { flag: 'wx' });
  }
  stage = 'snapshot save';
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, `${key}-${label}.json`), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ imageKey: report.imageKey, label, ownerVerified: true,
    freshness: report.freshness, x2Discovery,
    downloads: Object.fromEntries(Object.entries(report.downloads).map(([name, data]) =>
      [name, { status: data.status, bytes: data.bytes, width: data.width, height: data.height }])),
    snapshotSaved: true,
  }, null, 2));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => {
  // Fetch exceptions and API response bodies may contain credentials; never print them.
  const safe = /^(API HTTP \d+|API code [0-9a-z]+|Display derivative HTTP \d+|Display dimensions do not match requested size\.|Owner identity mismatch\.|Unexpected image record\.|No image size details link\.|Unexpected API origin\.|Unexpected image origin\.)$/.test(error.message)
    ? error.message : error.code === 'EEXIST' ? 'Snapshot already exists; choose a new label.' : 'Read-only owner verification failed.';
  console.error(`${safe} Stage: ${stage}; error type: ${error.name}; code: ${/^[A-Z0-9_]+$/.test(error.cause?.code || error.code || '') ? error.cause?.code || error.code : 'unavailable'}`);
  process.exitCode = 1;
});
