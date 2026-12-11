// Development only. Never imported by application components or public endpoints.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const slots = new Set(['s', 'm', 'l']);
const extensions = /\.(?:jpg|jpeg|webp)$/i;
const filename = /^[a-f0-9]{64}\.(?:json|body)$/;

export function publicImageRequest(value, eligible) {
  const url = new URL(value, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'img' || !/^i-[A-Za-z0-9]+$/.test(parts[1] || '') || !eligible.has(parts[1])) return null;
  let slot;
  if (parts.length === 3 && extensions.test(parts[2])) {
    const compact = parts[2].match(/^(s|m|l|xl|src|x2)\.(?:jpg|jpeg|webp)$/i);
    slot = compact ? compact[1].toLowerCase() : 'l';
  } else if (parts.length === 4 && slots.has(parts[2]) && extensions.test(parts[3])) slot = parts[2];
  if (!slots.has(slot) || url.pathname.includes('%') || url.href.length > 4096) return null;
  return { id: parts[1], slot, requestPath: url.pathname + url.search };
}

export async function createDevImageCache({
  root = process.cwd(), directory = path.join(root, '.cache/k4-public-images'),
  ttlMs = 86400000, maxBytes = 1024 ** 3, maxImageBytes = 10 * 1024 ** 2,
  concurrency = 4, maxUpstreamRequests = 1000, fetcher = fetch,
  origin = 'https://www.k4studios.com', eligible: configuredEligible,
} = {}) {
  root = path.resolve(root); directory = path.resolve(directory);
  if (!directory.startsWith(root + path.sep)) throw Error('Development cache must stay inside the workspace');
  if (![ttlMs, maxBytes, maxImageBytes, concurrency, maxUpstreamRequests].every(n => Number.isInteger(n) && n > 0)) throw Error('Invalid development cache limits');
  const readRegistry = async () => JSON.parse(await fs.readFile(path.join(root, 'src/data/imageDeliveryReady.json'), 'utf8'));
  let registry = configuredEligible ? null : await readRegistry();
  let eligible = configuredEligible || new Set(Object.keys(registry.eligibleImages || {}));
  let registryTime = configuredEligible ? null : (await fs.stat(path.join(root, 'src/data/imageDeliveryReady.json'))).mtimeMs;
  const reloadRegistry = async () => {
    if (configuredEligible) return;
    const time = (await fs.stat(path.join(root, 'src/data/imageDeliveryReady.json'))).mtimeMs;
    if (time !== registryTime) { registry = await readRegistry(); eligible = new Set(Object.keys(registry.eligibleImages || {})); registryTime = time; }
  };
  await fs.mkdir(directory, { recursive: true });
  const realRoot = await fs.realpath(root), realDirectory = await fs.realpath(directory);
  const normalize = p => process.platform === 'win32' ? p.toLowerCase() : p;
  if (!normalize(realDirectory).startsWith(normalize(realRoot) + path.sep)) throw Error('Cache resolves outside the workspace');
  directory = realDirectory;
  await fs.mkdir(path.join(directory, 'refresh'), { recursive: true });
  await fs.mkdir(path.join(directory, 'stats'), { recursive: true });
  const stats = { startedAt: new Date().toISOString(), requests: 0, hits: 0, coalesced: 0, upstreamRequests: 0, errors: 0 };
  const statsFile = path.join(directory, 'stats', crypto.randomUUID() + '.json');
  let persist = Promise.resolve(), active = 0;
  const waiting = [], pending = new Map();
  const atomic = async (file, bytes) => { const temp = file + '.' + crypto.randomUUID() + '.tmp'; try { await fs.writeFile(temp, bytes); await fs.rename(temp, file); } finally { await fs.unlink(temp).catch(() => {}); } };
  const record = () => { const json = JSON.stringify(stats); persist = persist.catch(() => {}).then(() => atomic(statsFile, json)); return persist; };
  const lock = async (name, fn) => {
    const file = path.join(directory, name + '.lock');
    const deadline = Date.now() + 65000;
    let handle;
    while (!handle) {
      try { handle = await fs.open(file, 'wx'); await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: Date.now() })); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        // Recover only locks whose process has exited, never just slow downloads.
        try { const old = JSON.parse(await fs.readFile(file, 'utf8')); try { process.kill(old.pid, 0); } catch (e) { if (e.code === 'ESRCH') { await fs.unlink(file).catch(() => {}); continue; } } } catch {}
        if (Date.now() > deadline) throw Error('Development cache is busy; inspect the running cache process');
        await pause(25);
      }
    }
    try { return await fn(); } finally { await handle.close(); await fs.unlink(file).catch(() => {}); }
  };
  const stamp = async id => fs.readFile(path.join(directory, 'refresh', id), 'utf8').catch(e => { if (e.code === 'ENOENT') return ''; throw e; });
  const cacheKey = async image => digest(origin + image.requestPath + '\n' + await stamp('all') + '\n' + await stamp(image.id));
  const read = async key => {
    try {
      const meta = JSON.parse(await fs.readFile(path.join(directory, key + '.json'), 'utf8'));
      if (meta.expiresAt <= Date.now()) return null;
      const file = path.join(directory, key + '.body'), body = await fs.readFile(file);
      if (body.length !== meta.bytes || digest(body) !== meta.sha256) return null;
      await fs.utimes(file, new Date(), new Date(meta.filledAt));
      return { ...meta, body };
    } catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return null; throw error; }
  };
  const entries = async () => {
    const names = (await fs.readdir(directory)).filter(n => /^[a-f0-9]{64}\.body$/.test(n));
    return (await Promise.all(names.map(async name => { try { const info = await fs.stat(path.join(directory, name)); return { key: name.slice(0, -5), bytes: info.size, accessed: info.atimeMs }; } catch { return null; } }))).filter(Boolean);
  };
  const store = (key, value) => lock('maintenance', async () => {
    const files = await entries(); let bytes = files.reduce((n, f) => n + f.bytes, 0);
    for (const file of files.sort((a, b) => a.accessed - b.accessed)) {
      if (file.key !== key && bytes + value.body.length <= maxBytes) break;
      // Delete only validated files immediately inside this cache directory.
      for (const ext of ['body', 'json']) await fs.unlink(path.join(directory, file.key + '.' + ext)).catch(e => { if (e.code !== 'ENOENT') throw e; });
      bytes -= file.bytes;
    }
    if (value.body.length > maxBytes) throw Error('Image exceeds the development cache capacity');
    await atomic(path.join(directory, key + '.body'), value.body);
    const { body, ...meta } = value; await atomic(path.join(directory, key + '.json'), JSON.stringify(meta));
  });
  const download = async image => {
    if (active >= concurrency) await new Promise(resolve => waiting.push(resolve));
    else active++;
    try {
      if (stats.upstreamRequests >= maxUpstreamRequests) throw Error('Local image fetch budget reached; inspect dev:images status before restarting');
      stats.upstreamRequests++; await record();
      const response = await fetcher(new URL(image.requestPath, origin), {
        headers: { Accept: 'image/webp,image/jpeg', 'User-Agent': 'K4-Cache-Warmer/1.0 LocalDevelopment' },
        redirect: 'error', signal: AbortSignal.timeout(30000),
      });
      const type = response.headers.get('content-type')?.split(';')[0];
      if (response.status !== 200 || !['image/webp', 'image/jpeg'].includes(type)) { await response.body?.cancel(); throw Error('Public image origin returned ' + response.status + '; response was not cached'); }
      if (Number(response.headers.get('content-length')) > maxImageBytes) { await response.body?.cancel(); throw Error('Image exceeds development byte limit'); }
      const chunks = []; let size = 0;
      const reader = response.body.getReader();
      for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > maxImageBytes) { await reader.cancel(); throw Error('Image exceeds development byte limit'); } chunks.push(value); }
      const body = Buffer.concat(chunks);
      if (type === 'image/jpeg' ? body[0] !== 255 || body[1] !== 216 : body.toString('ascii', 0, 4) !== 'RIFF' || body.toString('ascii', 8, 12) !== 'WEBP') throw Error('Origin did not return a valid display-image signature');
      return { id: image.id, slot: image.slot, requestPath: image.requestPath, type, bytes: body.length, sha256: digest(body), filledAt: Date.now(), expiresAt: Date.now() + ttlMs, body };
    } finally { const next = waiting.shift(); if (next) next(); else active--; }
  };
  const get = async value => {
    await reloadRegistry();
    const image = publicImageRequest(value, eligible); if (!image) return null;
    stats.requests++;
    const key = await cacheKey(image), hit = await read(key);
    if (hit) { stats.hits++; await record(); return { ...hit, status: 'HIT' }; }
    if (pending.has(key)) { stats.coalesced++; const data = await pending.get(key); await record(); return { ...data, status: 'COALESCED' }; }
    const fill = lock(key, async () => {
      const shared = await read(key); if (shared) { stats.hits++; return { ...shared, status: 'HIT' }; }
      const result = await download(image); await store(key, result); return { ...result, status: 'MISS' };
    });
    pending.set(key, fill);
    try { return await fill; } catch (error) { stats.errors++; throw error; } finally { pending.delete(key); await record(); }
  };
  const refresh = async ({ imageId, gallery, all = false }) => {
    await reloadRegistry();
    let ids;
    if (all) ids = ['all'];
    else if (imageId) { if (!eligible.has(imageId)) throw Error('Image is outside the approved public catalog'); ids = [imageId]; }
    else if (gallery && registry) {
      const index = registry.galleries.indexOf(gallery.replace(/^\//, ''));
      if (index < 0) throw Error('Unknown gallery; use its full gallery path');
      ids = Object.entries(registry.eligibleImages).filter(([, indexes]) => indexes.includes(index)).map(([id]) => id);
    } else throw Error('Choose --image, --gallery, or --all');
    for (const id of ids) await atomic(path.join(directory, 'refresh', id), crypto.randomUUID());
    return { invalidated: ids.length, upstreamRequests: 0 };
  };
  const status = async () => {
    await persist;
    const totals = { requests: 0, hits: 0, coalesced: 0, upstreamRequests: 0, errors: 0 };
    for (const file of await fs.readdir(path.join(directory, 'stats'))) {
      if (!file.endsWith('.json')) continue;
      try { const s = JSON.parse(await fs.readFile(path.join(directory, 'stats', file), 'utf8')); for (const k of Object.keys(totals)) totals[k] += s[k] || 0; } catch {}
    }
    const files = await entries();
    return { directory, ttlHours: ttlMs / 3600000, capacityBytes: maxBytes, cachedImages: files.length, bodyBytes: files.reduce((n, f) => n + f.bytes, 0), ...totals, upstreamRequestsAvoided: totals.hits + totals.coalesced };
  };
  const clear = () => lock('maintenance', async () => { await refresh({ all: true }); let removed = 0; for (const name of await fs.readdir(directory)) if (filename.test(name)) { await fs.unlink(path.join(directory, name)).catch(e => { if (e.code !== 'ENOENT') throw e; }); removed++; } return { removedFiles: removed }; });
  return { get, refresh, status, clear };
}

export async function createDevImageMiddleware(options = {}) {
  const cache = await createDevImageCache(options);
  return async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) return false;
    let host; try { host = new URL('http://' + req.headers.host).hostname; } catch { return false; }
    if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return false;
    try {
      const result = await cache.get(req.url); if (!result) return false;
      // Browser revalidation stays LOCAL, so explicit disk refresh takes effect.
      // Never copy origin Age, cookies, or cache policy into this development response.
      const etag = '"' + result.sha256 + '"';
      res.setHeader('Cache-Control', 'private, no-cache');
      res.setHeader('X-K4-Dev-Cache', result.status);
      res.setHeader('Content-Type', result.type);
      res.setHeader('ETag', etag);
      if (req.headers['if-none-match'] === etag) { res.statusCode = 304; res.end(); return true; }
      res.setHeader('Content-Length', result.body.length);
      res.end(req.method === 'HEAD' ? undefined : result.body); return true;
    } catch (error) {
      res.statusCode = 502; res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'text/plain');
      res.end('Local image cache: ' + error.message); return true;
    }
  };
}
