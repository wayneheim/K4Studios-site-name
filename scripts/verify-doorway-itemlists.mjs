import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { parse } from 'parse5';

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const origin = option('--origin', 'http://127.0.0.1:4321');
const ssrOrigin = option('--ssr-origin', origin);
const baselineDir = option('--baseline', 'tmp/doorway-itemlist-repair');
const output = option('--output', 'tmp/doorway-itemlist-repair/local-verification.json');
const dist = option('--dist', '');
const painterlyCorrections = option('--painterly-corrections', '');
const baseline = JSON.parse(fs.readFileSync(path.join(baselineDir, 'baseline.json')));
const changedRoutes = new Set(baseline.slice(0, 5).map(row => row.route));
const walk = node => [node, ...(node.childNodes || []).flatMap(walk)];
const attr = (node, key) => node?.attrs?.find(a => a.name === key)?.value;
const normalize = value => String(value || '').replace(/\s+/g, ' ').trim();
// Production enables the existing R2 WebP delivery configuration; development uses JPEG.
// Compare the same artwork/size/path without treating that pre-existing build setting as an edit.
const artworkDelivery = value => String(value).replace(/(?:https:\/\/(?:www\.)?k4studios\.com)?\/img\/i-[A-Za-z0-9]+\/[^\s,"<>]+/g, source => {
  const url = new URL(source, 'https://www.k4studios.com');
  url.pathname = url.pathname.replace(/\.webp$/i, '.jpg');
  url.searchParams.delete('__k4delivery');
  return source.startsWith('https://') ? url.href : url.pathname + url.search + url.hash;
});
const normalizeDelivery = value => Array.isArray(value) ? value.map(normalizeDelivery) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, child]) => [key, normalizeDelivery(child)])) : typeof value === 'string' ? artworkDelivery(value) : value;
const text = node => !node ? '' : node.nodeName === '#text' ? node.value : (node.childNodes || []).map(text).join('');
const hasClass = (node, value) => (attr(node, 'class') || '').split(/\s+/).includes(value);
const urlPath = value => new URL(value, 'https://www.k4studios.com').pathname;
const visibleText = node => {
  if (!node || ['script', 'style'].includes(node.tagName)) return '';
  // Cloudflare restores these protected email addresses in the visitor's browser.
  const encoded = attr(node, 'data-cfemail');
  if (encoded && /^[a-f0-9]+$/i.test(encoded)) {
    const key = Number.parseInt(encoded.slice(0, 2), 16);
    return (encoded.slice(2).match(/../g) || []).map(byte => String.fromCharCode(Number.parseInt(byte, 16) ^ key)).join('');
  }
  return node.nodeName === '#text' ? node.value : (node.childNodes || []).map(visibleText).join('');
};
function inspect(html) {
  const doc = parse(html), nodes = walk(doc);
  const schemas = nodes.filter(n => n.tagName === 'script' && attr(n, 'type') === 'application/ld+json').map(n => JSON.parse(text(n)));
  const collectionList = schemas.flatMap(schema => schema['@graph'] || [schema]).find(n => n['@type'] === 'ItemList' && n['@id']?.endsWith('#itemlist'));
  const cards = nodes.filter(n => n.tagName === 'div' && hasClass(n, 'ssr-card') && n.attrs?.some(a => a.name === 'data-artwork-number')).map(card => {
    const children = walk(card);
    const link = children.find(n => n.tagName === 'a' && attr(n, 'data-image-id'));
    const description = children.find(n => hasClass(n, 'collector-note-teaser'));
    return { title: attr(card, 'data-title'), url: urlPath(attr(link, 'href')), description: normalize(description ? text(description) : '') };
  });
  return {
    schemas: normalizeDelivery(schemas), collectionList, cards,
    images: nodes.filter(n => n.tagName === 'img').map(n => n.attrs.filter(a => !a.name.startsWith('data-astro-')).map(a => a.name === 'alt' ? a : { ...a, value: artworkDelivery(a.value) })),
    meta: nodes.filter(n => n.tagName === 'meta').map(n => normalizeDelivery(n.attrs).map(a => attr(n, 'property') === 'og:image:type' && a.name === 'content' && a.value === 'image/webp' ? { ...a, value: 'image/jpeg' } : a)),
    title: text(nodes.find(n => n.tagName === 'title')),
    canonical: attr(nodes.find(n => n.tagName === 'link' && attr(n, 'rel') === 'canonical'), 'href'),
    bodyText: normalize(visibleText(nodes.find(n => n.tagName === 'body'))),
  };
}
const withoutCollectionList = schemas => schemas.map(schema => schema['@graph'] ? {
  ...schema, '@graph': schema['@graph'].filter(n => !(n['@type'] === 'ItemList' && n['@id']?.endsWith('#itemlist'))),
} : schema);
const results = [];
for (const [index, row] of baseline.entries()) {
  try {
    let html, status, cacheControl;
    const staticFile = dist ? path.join(dist, row.route, 'index.html') : '';
    if (staticFile && fs.existsSync(staticFile)) { html = fs.readFileSync(staticFile, 'utf8'); status = 200; }
    else {
      const response = await fetch((row.route.startsWith('/admin/') ? ssrOrigin : origin) + row.route, { signal: AbortSignal.timeout(60000) });
      status = response.status; cacheControl = response.headers.get('cache-control'); html = await response.text();
    }
    assert.equal(status, row.status, row.route + ': response status');
    if (!dist) fs.writeFileSync(path.join(baselineDir, `after-${index}.html`), html);
    const current = inspect(html), old = inspect(fs.readFileSync(path.join(baselineDir, `before-${index}.html`), 'utf8'));
    if (row.route === '/Blog/what-is-painterly-photography' && painterlyCorrections) {
      const approved = JSON.parse(fs.readFileSync(painterlyCorrections));
      const changes = new Map();
      for (const [id, value] of [['i-Nn7scqm', approved.fenceAlt], ['i-pNSX6cp', approved.lawmanAlt]]) {
        const image = old.images.find(attrs => attrs.some(a => a.name === 'src' && a.value.includes(`/${id}/`)));
        assert.ok(image && value, 'Approved painterly correction ' + id);
        changes.set(image.find(a => a.name === 'alt').value, value);
        assert.ok(current.images.some(attrs => attrs.some(a => a.name === 'src' && a.value.includes(`/${id}/`)) && attrs.some(a => a.name === 'alt' && a.value === value)), id + ': exact corrected alt');
      }
      const replaceApproved = value => Array.isArray(value) ? value.map(replaceApproved) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, child]) => [key, replaceApproved(child)])) : changes.get(value) || value;
      old.schemas = replaceApproved(old.schemas);
      old.images = replaceApproved(old.images);
      assert.equal(current.bodyText, old.bodyText, 'Painterly corrections preserve visible copy');
      assert.deepEqual(current.meta, old.meta, 'Painterly corrections preserve meta tags');
    }
    if (changedRoutes.has(row.route)) {
      const list = current.collectionList;
      assert.ok(list, row.route + ': collection ItemList exists');
      assert.equal(list.numberOfItems, list.itemListElement.length, row.route + ': declared = emitted');
      assert.equal(list.numberOfItems, current.cards.length, row.route + ': emitted = displayed cards');
      for (const [i, entry] of list.itemListElement.entries()) {
        const card = current.cards[i];
        assert.equal(entry.position, i + 1, row.route + ': sequential positions');
        assert.equal(urlPath(entry.url), card.url, row.route + ': same artwork URLs in display order');
        assert.equal(entry.item['@id'], entry.url, row.route + ': artwork reference agrees');
        assert.equal(entry.name, card.title, row.route + ': exact visible title');
        if (entry.description) assert.equal(normalize(entry.description), card.description, row.route + ': exact displayed description');
        else assert.ok(!card.description || card.description === 'Image description preview available for this artwork.', row.route + ': no missing real description');
      }
      assert.deepEqual(current.cards, old.cards, row.route + ': cards and their order unchanged');
      assert.deepEqual(current.images, old.images, row.route + ': all image attributes and alts unchanged');
      assert.deepEqual(current.meta, old.meta, row.route + ': all meta tags unchanged');
      assert.equal(current.title, old.title, row.route + ': title unchanged');
      assert.equal(current.canonical, old.canonical, row.route + ': canonical unchanged');
      assert.equal(current.bodyText, old.bodyText, row.route + ': visible text unchanged');
      assert.deepEqual(withoutCollectionList(current.schemas), withoutCollectionList(old.schemas), row.route + ': all other schema unchanged');
      results.push({ route: row.route, passed: true, status, cacheControl, declared: list.numberOfItems, emitted: list.itemListElement.length, displayedCards: current.cards.length, urlAndOrderMatch: '100%', descriptions: list.itemListElement.filter(n => n.description).length, otherSchemaUnchanged: true, altsAndVisibleContentUnchanged: true });
    } else {
      // Narrative sample pools and the homepage hero can rotate independently of this repair.
      // All controls must serve parseable JSON-LD; stable collection/article schemas stay exact.
      if (row.route.endsWith('/all') || row.route === '/One-Image-Movie' || row.route === '/Blog/what-is-painterly-photography') {
        assert.deepEqual(current.schemas, old.schemas, row.route + ': control schema unchanged');
        assert.deepEqual(current.images, old.images, row.route + ': control alts unchanged');
      }
      results.push({ route: row.route, passed: true, status, cacheControl, jsonLdBlocks: current.schemas.length, control: true });
    }
    if (!dist) fs.writeFileSync(path.join(baselineDir, `after-${index}.html`), html);
  } catch (error) {
    results.push({ route: row.route, passed: false, error: error.message.split('\n')[0] });
  }
}
const report = { checkedAt: new Date().toISOString(), origin, dist: dist || undefined, passed: results.every(row => row.passed), results };
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;
