import fs from 'node:fs';
import dotenv from 'dotenv';
const env = {...dotenv.parse(fs.readFileSync('.env')), ...dotenv.parse(fs.readFileSync('.env.local'))};
const raw = fs.readFileSync('C:/Users/Wayne/.codex/attachments/281e0181-e9a1-40e8-905c-856782bf07c4/Pasted text.txt', 'utf8');
const lines = raw.split(/\r?\n/).map(s => s.trim());
const pieces = [];
for (let i = 1; i < lines.length; i++) {
  if (/^i-[A-Za-z0-9]{7}(?:\s|$)/.test(lines[i])) {
    pieces.push({piece: lines[i-1], key: lines[i].match(/^i-([A-Za-z0-9]{7})/)[1]});
  }
}
pieces.push({piece: 'With Reverence and Intent — alternate candidate', key: 's3gWRxq'});
async function request(uri, params = {}) {
  const u = new URL(uri, 'https://api.smugmug.com');
  u.searchParams.set('APIKey', env.SMUGMUG_API_KEY);
  for (const [k,v] of Object.entries(params)) u.searchParams.set(k,v);
  const r = await fetch(u, {headers:{Accept:'application/json'}});
  const b = await r.json();
  if (!r.ok || b.Code >= 400) throw new Error(`SmugMug ${r.status}: ${b.Message}`);
  return b.Response;
}
const albums = new Map();
const results = [];
for (const p of pieces) {
  try {
    const {Image: image} = await request(`/api/v2/image/${p.key}`);
    const path = new URL(image.ThumbnailUrl).pathname.split(`/i-${p.key}/`)[0];
    if (!albums.has(path)) {
      const lookup = await request('/api/v2/user/wayne-heim!urlpathlookup', {urlpath:path});
      const uri = lookup.Album?.Uri || lookup.Node?.Uris?.Album?.Uri;
      if (!uri) throw new Error('Album not resolved');
      const {Album: album} = await request(uri);
      albums.set(path, album.WebUri);
    }
    results.push({...p, buy: `${albums.get(path).replace(/\/$/,'')}/i-${p.key}/buy`, width:image.OriginalWidth, height:image.OriginalHeight, file:image.FileName, thumbnail:image.ThumbnailUrl, canBuy:image.CanBuy});
  } catch (e) {results.push({...p,error:e.message});}
}
fs.writeFileSync('tmp-book-buy-links.json', JSON.stringify(results,null,2));
console.log(JSON.stringify(results,null,2));
