// Offline investigation only. Reads existing HTML/feed files; never serves,
// renders, publishes, changes routing, or calls a remote service.
// A future approved renderer can export responses to --candidate-dir for the
// same comparisons. Missing candidate responses are failures, not fallbacks.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parse, parseFragment } from 'parse5';
import { XMLParser } from 'fast-xml-parser';
import { parseArgs } from 'node:util';
import { listMerchantLandingVariants } from '../src/data/commerce/merchantInventory.js';

const { values } = parseArgs({ options: {
  dist: { type: 'string', default: 'dist' },
  feed: { type: 'string', default: 'public/google-merchant-feed.xml' },
  report: { type: 'string', default: 'docs/merchant-shared-rendering-baseline-2026-12-07.json' },
  'candidate-dir': { type: 'string' },
} });
const started = performance.now();
const feedBytes = fs.readFileSync(values.feed);
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const items = [new XMLParser({ parseTagValue: false }).parse(feedBytes.toString()).rss.channel.item].flat();
const currentOffers = new Map(listMerchantLandingVariants().map(v => [new URL(v.offer.link).pathname, v.offer]));
const failures = {};
function finding(kind, value) {
  failures[kind] ||= { count: 0, examples: [] };
  const group = failures[kind];
  group.count++;
  if (group.examples.length < 12) group.examples.push(value);
}
function fileFor(root, pathname) {
  const directory = path.resolve(root);
  const file = path.resolve(directory, '.' + decodeURIComponent(pathname), 'index.html');
  if (!file.startsWith(directory + path.sep)) throw Error('HTML path escaped the artifact directory');
  return file;
}
function attrs(source) {
  return Object.fromEntries((parseFragment('<i ' + source + '></i>').childNodes[0]?.attrs || []).map(a => [a.name, a.value]));
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
  return value;
}
const same = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));
function describe(html, expectedSku) {
  const schemas = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/application\/ld\+json/i.test(m[1])) continue;
    const a = attrs(m[1]);
    const json = JSON.parse(m[2]);
    schemas.push({ label: a['data-k4-schema'] || null, json });
  }
  const flat = schemas.flatMap(x => x.json['@graph'] || [x.json]);
  const product = flat.find(x => [x['@type']].flat().includes('Product') && (!expectedSku || x.sku === expectedSku));
  const artwork = schemas.find(x => x.label === 'artwork-license')?.json;
  const webpage = flat.find(x => [x['@type']].flat().includes('WebPage'));
  const islands = [...html.matchAll(/<astro-island\b([^>]*)>/gi)].map(m => attrs(m[1]));
  const viewer = islands.find(x => x['component-url']?.includes('ChapterGalleryDirect'));
  const props = viewer ? JSON.parse(viewer.props) : null;
  const canonical = [...html.matchAll(/<link\b([^>]*)>/gi)].map(m => attrs(m[1])).find(x => x.rel === 'canonical')?.href;
  const social = [...html.matchAll(/<meta\b([^>]*)>/gi)].map(m => attrs(m[1])).filter(x => ['og:url', 'twitter:url'].includes(x.property || x.name));
  return { canonical, product, artwork, webpage, social, viewer: viewer ? {
    component: viewer['component-url'], renderer: viewer['renderer-url'], client: viewer.client,
    props, ssr: Object.hasOwn(viewer, 'ssr'),
  } : null, labels: schemas.map(x => x.label) };
}
function visibleTextAndStructure(html) {
  const text = [], islands = [], headings = [], assets = new Set();
  function walk(node, hidden = false) {
    const a = Object.fromEntries((node.attrs || []).map(x => [x.name, x.value]));
    hidden ||= Object.hasOwn(a, 'hidden') || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(a.style || '')
      || /(^|\s)hidden(\s|$)/.test(a.class || '') || ['script', 'style', 'template'].includes(node.tagName);
    if (node.nodeName === '#text' && !hidden) text.push(node.value);
    if (node.tagName === 'astro-island') islands.push(a['component-url']);
    if (node.tagName === 'script' && a.src) assets.add(a.src);
    if (node.tagName === 'link' && ['stylesheet', 'modulepreload'].includes(a.rel)) assets.add(a.href);
    if (/^h[1-6]$/.test(node.tagName || '') && !hidden) headings.push(node.tagName);
    for (const child of node.childNodes || []) walk(child, hidden);
  }
  walk(parse(html));
  const normalized = text.join(' ').replace(/\s+/g, ' ').trim();
  return { visibleTextHash: sha(normalized), dollarAmounts: normalized.match(/\$\s?[\d,.]+/g) || [],
    islandComponents: islands, scriptAndStyleAssets: [...assets].sort(), visibleHeadingTags: headings,
    limitation: 'HTML attribute/class heuristic only; stylesheet-computed visibility and hydration require browser checks.' };
}
const report = {
  checkedAt: new Date().toISOString(), scope: 'Offline existing-artifact comparisons; no proposed serving implementation.',
  productionBaseline: 'Wayne confirms the current /print/ feed has been processed successfully by Google and is working in production.',
  feed: { path: values.feed, sha256: sha(feedBytes), items: items.length },
  currentLocalCatalogOffers: currentOffers.size, candidateDirectory: values['candidate-dir'] || null,
  candidateEquivalenceStatus: values['candidate-dir'] ? 'RUNNING' : 'NOT_RUN_NO_RENDERER_IMPLEMENTED',
  lanes: {}, missingVariantFiles: 0, missingArtworkFiles: 0,
  variantBytes: 0, uniqueArtworkBytes: 0, distinctArtworkPages: 0,
  schemaPriceMatchesFeed: 0, schemaAvailabilityMatchesFeed: 0, schemaIdentityMatchesFeed: 0,
  hydrationProductKeyMatches: 0, samples: [], candidateCompared: 0, candidateDifferences: 0,
};
const seenArtwork = new Set(), sampleLanes = new Set(), artworkDescriptions = new Map();
for (const item of items) {
  const route = new URL(item['g:link']).pathname;
  const [artworkPath, key] = route.split('/print/');
  if (!key) { finding('unexpectedFeedRoute', route); continue; }
  const lane = key.split('-')[0];
  report.lanes[lane] = (report.lanes[lane] || 0) + 1;
  const variantFile = fileFor(values.dist, route), artworkFile = fileFor(values.dist, artworkPath);
  if (!fs.existsSync(variantFile)) { report.missingVariantFiles++; finding('missingVariant', route); continue; }
  const html = fs.readFileSync(variantFile, 'utf8');
  report.variantBytes += Buffer.byteLength(html);
  const baseExists = fs.existsSync(artworkFile);
  if (!baseExists) { report.missingArtworkFiles++; finding('missingArtwork', artworkPath); }
  if (baseExists && !seenArtwork.has(artworkPath)) {
    seenArtwork.add(artworkPath); report.uniqueArtworkBytes += fs.statSync(artworkFile).size;
  }
  let variant;
  try { variant = describe(html, item['g:id']); }
  catch (error) { finding('invalidVariantHtmlMetadata', { route, error: error.message }); continue; }
  const offer = variant.product?.offers;
  if (Number(offer?.price) === Number.parseFloat(item['g:price'])) report.schemaPriceMatchesFeed++;
  else finding('localPriceVersusPublishedFeed', { route, feed: item['g:price'], local: offer?.price });
  const expectedAvailability = item['g:availability'] === 'out_of_stock' ? 'OutOfStock' : 'InStock';
  if (offer?.availability?.endsWith('/' + expectedAvailability)) report.schemaAvailabilityMatchesFeed++;
  else finding('localAvailabilityVersusPublishedFeed', { route, feed: item['g:availability'], local: offer?.availability });
  if (variant.product?.sku === item['g:id'] && variant.canonical === item['g:link'] && offer?.url === item['g:link']) report.schemaIdentityMatchesFeed++;
  else finding('localIdentityVersusPublishedFeed', route);
  if (variant.viewer?.props?.initialMerchantProductKey?.[1] === key) report.hydrationProductKeyMatches++;
  else finding('hydrationProductKey', route);
  const current = currentOffers.get(route);
  if (!current) finding('publishedOfferAbsentFromLocalCatalog', route);
  else if (Number(current.price) !== Number.parseFloat(item['g:price']) || current.availability !== item['g:availability'])
    finding('currentCatalogVersusPublishedFeed', { route, feedPrice: item['g:price'], localPrice: current.price, feedAvailability: item['g:availability'], localAvailability: current.availability });
  if (baseExists && !artworkDescriptions.has(artworkPath)) {
    const baseHtml = fs.readFileSync(artworkFile, 'utf8');
    artworkDescriptions.set(artworkPath, describe(baseHtml));
  }
  const artwork = artworkDescriptions.get(artworkPath);
  if (!sampleLanes.has(lane) && artwork) {
    sampleLanes.add(lane);
    const baseHtml = fs.readFileSync(artworkFile, 'utf8');
    report.samples.push({ lane, route, artworkPath, price: item['g:price'], sku: item['g:id'],
      sameViewerComponent: variant.viewer?.component === artwork.viewer?.component,
      sameDirectImagePayload: same(variant.viewer?.props?.directImagePayload, artwork.viewer?.props?.directImagePayload),
      variantProductKey: variant.viewer?.props?.initialMerchantProductKey?.[1],
      artworkProductKey: artwork.viewer?.props?.initialMerchantProductKey?.[1] || null,
      variantSchemaLabels: variant.labels, artworkSchemaLabels: artwork.labels,
      variantOfferType: offer?.['@type'], artworkOfferType: artwork.artwork?.offers?.['@type'],
      initialVariant: visibleTextAndStructure(html), initialArtwork: visibleTextAndStructure(baseHtml),
      differencesRequired: ['canonical/social/WebPage identities', 'ImageObject/VisualArtwork offer and identity',
        'selected Product/Offer schema including SKU/group/size/material/availability/returns/shipping',
        'Astro serialized initialMerchantProductKey; matching SSR and hydration state',
        'any actual viewer, visible price, navigation, or share-content differences observed in browser checks'],
    });
  }
  if (values['candidate-dir']) {
    const candidateFile = fileFor(values['candidate-dir'], route);
    if (!fs.existsSync(candidateFile)) { report.candidateDifferences++; finding('candidateMissingResponse', route); continue; }
    try {
      const candidateHtml = fs.readFileSync(candidateFile, 'utf8');
      const candidate = describe(candidateHtml, item['g:id']);
      report.candidateCompared++;
      const differingFields = Object.keys(variant).filter(field => !same(variant[field], candidate[field]));
      const structure = visibleTextAndStructure(html), candidateStructure = visibleTextAndStructure(candidateHtml);
      if (!same(structure, candidateStructure)) differingFields.push('visibleTextOrAssetsOrIslandComponents');
      if (differingFields.length) { report.candidateDifferences++; finding('candidateSemanticDifference', { route, fields: differingFields }); }
    } catch (error) { report.candidateDifferences++; finding('candidateInvalidResponse', { route, error: error.message }); }
  }
}
report.distinctArtworkPages = seenArtwork.size;
report.failures = failures;
report.catalogAndArtifactCaveat = 'Local output and current source catalog may contain unpublished edits. Differences from the published feed do not establish a production defect. The processed production implementation remains the baseline.';
report.candidateEquivalenceStatus = values['candidate-dir'] ? report.candidateDifferences ? 'FAIL' : 'PASS_OFFLINE_HTML_ONLY' : report.candidateEquivalenceStatus;
report.browserAndHttpCoverage = 'Not supplied by this offline comparator: hydration errors, computed visibility, cart behavior, analytics counts, HTTP status/headers, real latency/cache invalidation, and UA parity still require staged browser/runtime tests.';
if (sha(fs.readFileSync(values.feed)) !== report.feed.sha256) throw Error('Feed changed during the read-only audit');
report.seconds = (performance.now() - started) / 1000;
fs.mkdirSync(path.dirname(path.resolve(values.report)), { recursive: true });
fs.writeFileSync(values.report, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ report: values.report, feedItems: items.length, distinctArtworkPages: report.distinctArtworkPages,
  schemaIdentityMatchesFeed: report.schemaIdentityMatchesFeed, schemaPriceMatchesFeed: report.schemaPriceMatchesFeed,
  schemaAvailabilityMatchesFeed: report.schemaAvailabilityMatchesFeed, hydrationProductKeyMatches: report.hydrationProductKeyMatches,
  missingVariantFiles: report.missingVariantFiles, missingArtworkFiles: report.missingArtworkFiles,
  findingCounts: Object.fromEntries(Object.entries(failures).map(([key, value]) => [key, value.count])),
  candidateEquivalenceStatus: report.candidateEquivalenceStatus, seconds: report.seconds }, null, 2));
if (values['candidate-dir'] && report.candidateDifferences) process.exitCode = 1;
