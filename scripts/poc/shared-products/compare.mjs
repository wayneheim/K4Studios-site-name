// Compare physical production-style variants with the one-file local proof.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {XMLParser} from 'fast-xml-parser';
import {getProofCases, output, root} from './models.mjs';
const parser = new XMLParser({parseTagValue: false, ignoreAttributes: false});
const original = parser.parse(fs.readFileSync(path.join(root, 'public/google-merchant-feed.xml'), 'utf8'));
const proposed = parser.parse(fs.readFileSync(path.join(output, 'pilot-google-merchant-feed.xml'), 'utf8'));
const originals = original.rss.channel.item, proposals = proposed.rss.channel.item;
assert.equal(proposed.rss['@_xmlns:g'], original.rss['@_xmlns:g']);
assert.equal(proposals.length, originals.length);
let changedLinks = 0;
for (let index = 0; index < originals.length; index++) {
  const before = originals[index], after = proposals[index];
  if (before['g:link'] !== after['g:link']) changedLinks++;
  assert.deepEqual({...after, 'g:link': before['g:link']}, before, 'Only an approved landing link may differ.');
}
function nodes(html) {
  return [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    .flatMap(match => {const value = JSON.parse(match[1]); return value['@graph'] || [value];});
}
const sizes = html => ({bytes: Buffer.byteLength(html), gzipBytes: gzipSync(html).length});
const cases = (await getProofCases()).filter(row => !row.fixture && !row.expeditionSlug);
const rows = [];
for (const proof of cases) {
  const html = fs.readFileSync(path.join(output, 'dist', proof.route, 'index.html'), 'utf8');
  const group = nodes(html).find(node => node['@type'] === 'ProductGroup');
  assert.equal(group.hasVariant.length, proof.group.offers.length);
  assert.equal(group.url, proof.group.canonicalUrl);
  assert.ok(html.includes('href="' + proof.group.canonicalUrl + '"'));
  let variantBytes = 0, variantGzipBytes = 0;
  const comparisons = [];
  for (const offer of proof.group.offers) {
    const feedItem = originals.find(item => item['g:id'] === offer.id);
    assert.ok(feedItem, 'Sample product must exist in the working feed.');
    const oldRoute = new URL(feedItem['g:link']).pathname;
    const previous = fs.readFileSync(path.join(root, 'dist', oldRoute, 'index.html'), 'utf8');
    const oldProduct = nodes(previous).find(node => node['@type'] === 'Product' && node.sku === offer.id);
    const product = group.hasVariant.find(node => node.sku === offer.id);
    assert.ok(oldProduct); assert.ok(product);
    for (const field of ['price', 'priceCurrency', 'availability', 'itemCondition', 'hasMerchantReturnPolicy'])
      assert.deepEqual(product.offers[field], oldProduct.offers[field], offer.id + ' ' + field);
    if (offer.seriesKey === 'sketch') assert.deepEqual(product.offers.shippingDetails, oldProduct.offers.shippingDetails);
    assert.equal(product.inProductGroupWithID, offer.groupId);
    const bytes = sizes(previous); variantBytes += bytes.bytes; variantGzipBytes += bytes.gzipBytes;
    comparisons.push({id: offer.id, legacyRoute: oldRoute, selectionUrl: offer.url, matchingPriceAvailabilityPolicy: true});
  }
  const parent = fs.readFileSync(path.join(root, 'dist', proof.route, 'index.html'), 'utf8');
  rows.push({lane: proof.lane, canonical: proof.group.canonicalUrl, variants: comparisons.length,
    existingParent: sizes(parent), existingVariantFilesCombined: {bytes: variantBytes, gzipBytes: variantGzipBytes},
    sharedChapter: sizes(html), inlineProductGroupBytes: Buffer.byteLength(JSON.stringify(group)), comparisons});
}
const log = fs.readFileSync(path.join(output, 'astro-build.log'), 'utf8');
const report = {checkedAt: new Date().toISOString(), passed: true, published: false,
  feed: {offers: originals.length, changedLinks, unchangedOtherFields: true, preservedNamespace: true, expeditionOffers: 0},
  sizesAreRepresentative: true, sizeCaveat: 'Different isolated bundle graph and fixture metadata; this is not a precise full-site projection.',
  chapterRenderingLog: log.split(/\r?\n/).filter(line => /index\.html \(\+/.test(line)), rows};
fs.writeFileSync(path.join(root, 'docs/shared-product-group-proof-comparison-2026-12-07.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({passed: true, offers: originals.length, changedLinks, chapters: rows.length,
  oldVariantsBytes: rows.reduce((n,x) => n + x.existingVariantFilesCombined.bytes, 0),
  sharedChapterBytes: rows.reduce((n,x) => n + x.sharedChapter.bytes, 0),
  groupBytes: rows.map(row => row.inlineProductGroupBytes)}, null, 2));
