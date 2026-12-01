import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULTS = {
  candidate: path.join(REPO_ROOT, 'docs', 'merchant-feed-flip-2026-11-30', 'candidate', 'google-merchant-feed.xml'),
  archive: path.join(REPO_ROOT, 'docs', 'merchant-feed-flip-2026-11-30', 'archive', 'google-merchant-feed.live-before.xml'),
  dist: path.join(REPO_ROOT, 'tmp', 'merchant-feed-flip-preview', 'dist'),
  evidence: path.join(REPO_ROOT, 'docs', 'merchant-feed-flip-2026-11-30', 'scout-artifact-verification.json'),
};

function parseArgs(argv) {
  const result = { ...DEFAULTS, normalCart:false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--normal-cart') {
      result.normalCart = true;
      result.evidence = path.join(REPO_ROOT,'docs/merchant-feed-flip-2026-11-30/normal-cart-artifact-verification.json');
      continue;
    }
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    if (!(key in result)) throw new Error(`Unknown option: ${token}`);
    result[key] = path.resolve(argv[++index]);
  }
  return result;
}

function decodeEntities(value = '') {
  return String(value)
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function xmlValue(body, tag) {
  const match = body.match(new RegExp(`<g:${tag}>([\\s\\S]*?)<\\/g:${tag}>`, 'i'));
  return decodeEntities(match?.[1] || '').trim();
}

function parseFeed(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map((match) => {
    const body = match[1];
    return {
      id: xmlValue(body, 'id'),
      title: xmlValue(body, 'title'),
      description: xmlValue(body, 'description'),
      link: xmlValue(body, 'link'),
      imageLink: xmlValue(body, 'image_link'),
      availability: xmlValue(body, 'availability'),
      price: xmlValue(body, 'price'),
      condition: xmlValue(body, 'condition'),
      brand: xmlValue(body, 'brand'),
      mpn: xmlValue(body, 'mpn'),
      groupId: xmlValue(body, 'item_group_id'),
      size: xmlValue(body, 'size'),
      material: xmlValue(body, 'material'),
      label: xmlValue(body, 'custom_label_0'),
    };
  });
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function attributes(tag = '') {
  const result = {};
  for (const match of tag.matchAll(/([:\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
    result[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? '');
  }
  return result;
}

function stripHtml(value = '') {
  return decodeEntities(String(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')).trim();
}

function schemaNodes(html) {
  const nodes = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = attributes(match[1]);
    if (attrs.type !== 'application/ld+json') continue;
    try {
      const parsed = JSON.parse(decodeEntities(match[2]).trim());
      if (Array.isArray(parsed?.['@graph'])) nodes.push(...parsed['@graph']);
      else nodes.push(parsed);
    } catch (error) {
      nodes.push({ __parseError: error.message, __source: match[2].slice(0, 160) });
    }
  }
  return nodes;
}

function hasType(node, type) {
  const types = Array.isArray(node?.['@type']) ? node['@type'] : [node?.['@type']];
  return types.includes(type);
}

function normalizeSize(value = '') {
  return String(value).toLowerCase().replace(/inches|inch|in|[\s"×x]/g, '');
}

function numericPrice(value) {
  return Number(String(value).replace(/[^0-9.]/g, ''));
}

function productKeyFromLink(link) {
  return decodeURIComponent(new URL(link).pathname.split('/').filter(Boolean).at(-1) || '');
}

function artifactFileFor(link, dist) {
  const url = new URL(link);
  if (url.origin !== 'https://www.k4studios.com') throw new Error(`Unexpected origin: ${link}`);
  const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const filename = path.resolve(dist, relative, 'index.html');
  const root = path.resolve(dist) + path.sep;
  if (!filename.startsWith(root)) throw new Error(`Artifact path escaped dist: ${link}`);
  return filename;
}

function canonicalHref(html) {
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    if (String(attrs.rel).toLowerCase() === 'canonical') return attrs.href || '';
  }
  return '';
}

const ORDER = new Map([
  ['sketch-5x7-pearl', 10],
  ['foundation-8x10-pearl', 20],
  ['foundation-11x14-lustre', 30],
  ['chronicle-11x17-cotton-rag', 10],
  ['chronicle-16x20-cotton-rag', 20],
  ['chronicle-20x24-cotton-rag', 30],
  ['legend-30x40-cotton-rag', 40],
  ['legend-40x60-cotton-rag', 50],
]);

function orderedKeys(keys) {
  return [...keys].sort((left, right) => {
    const leftRank = ORDER.get(left) ?? (left.startsWith('engrained-') ? 60 : 999);
    const rightRank = ORDER.get(right) ?? (right.startsWith('engrained-') ? 60 : 999);
    return leftRank - rightRank || left.localeCompare(right);
  });
}

function seriesClass(item) {
  if (/^(?:Sketch|Foundation)/i.test(item.label)) return 'open';
  if (/^(?:Chronicle|Legend)/i.test(item.label)) return 'paper-limited';
  if (/^Engrained/i.test(item.label)) return 'engrained';
  return 'unknown';
}

function expect(condition, message, state) {
  if (condition) return;
  state.failureCount += 1;
  if (state.failures.length < 200) state.failures.push(message);
}

async function verifyKnownStaticEdgeRoute(dist, state) {
  const stagedRoot = path.dirname(path.resolve(dist));
  const edgePath = path.join(stagedRoot, 'netlify', 'edge-functions', 'smart-404-edge.ts');
  const manifestPath = path.join(stagedRoot, 'src', 'data', 'commerce', 'legacySketchPaths.generated.json');
  const edgeManifestPath = path.join(stagedRoot, 'netlify', 'edge-functions', '_shared', 'legacySketchPaths.generated.js');
  try {
    const ts = await import('typescript');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const edgeManifestSource = fs.readFileSync(edgeManifestPath, 'utf8');
    const edgeManifest = (await import(`${pathToFileURL(edgeManifestPath).href}?verify=${Date.now()}`)).default;
    const manifestParity = JSON.stringify(edgeManifest) === JSON.stringify(manifest);
    expect(manifestParity, 'Edge-shared manifest does not exactly match the build manifest', state);
    let source = fs.readFileSync(edgePath, 'utf8');
    source = source.replace(
      /import legacySketchBridge[^;]+;/,
      `import legacySketchBridge from 'data:text/javascript;base64,${Buffer.from(edgeManifestSource).toString('base64')}';`,
    );
    const javascript = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const edge = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`);
    let forwards = 0;
    let internalFetches = 0;
    const previousFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      internalFetches += 1;
      throw new Error('Known static bridge attempted an internal SSR fetch');
    };
    try {
      const response = await edge.default(
        new Request(`https://preview.invalid${manifest.paths[0]}`),
        { next: async () => { forwards += 1; return new Response('<p>static</p>', { status: 200 }); } },
      );
      const body = await response.text();
      const result = {
        path: manifest.paths[0],
        forwards,
        internalFetches,
        status: response.status,
        transport: response.headers.get('X-K4-Merchant-Transport'),
        manifestParity,
      };
      expect(forwards === 1, 'Known legacy edge route did not forward exactly once', state);
      expect(internalFetches === 0, 'Known legacy edge route performed an internal SSR fetch', state);
      expect(response.status === 200 && body === '<p>static</p>', 'Known legacy edge route changed the static response', state);
      expect(result.transport === 'static-bridge', 'Known legacy edge route lacks static transport marker', state);
      return result;
    } finally {
      globalThis.fetch = previousFetch;
    }
  } catch (error) {
    expect(false, `Unable to execute staged edge bridge: ${error.stack || error.message}`, state);
    return { error: error.message };
  }
}

function verifyVariantHtml({ item, group, html, state, normalCart = false }) {
  expect(canonicalHref(html) === item.link, `${item.id}: canonical mismatch`, state);

  const nodes = schemaNodes(html);
  const parseErrors = nodes.filter((node) => node?.__parseError);
  expect(parseErrors.length === 0, `${item.id}: invalid JSON-LD`, state);
  const products = nodes.filter((node) => hasType(node, 'Product'));
  expect(products.length === 1, `${item.id}: expected one Product schema, found ${products.length}`, state);
  const product = products[0];
  if (product) {
    expect(product.sku === item.id, `${item.id}: Product sku mismatch (${product.sku})`, state);
    expect(product.url === item.link, `${item.id}: Product URL mismatch`, state);
    expect(product.inProductGroupWithID === item.groupId, `${item.id}: schema group mismatch`, state);
    expect(normalizeSize(product.size) === normalizeSize(item.size), `${item.id}: schema size mismatch`, state);
    expect(product.material === item.material, `${item.id}: schema material mismatch`, state);
    const offer = Array.isArray(product.offers) ? product.offers[0] : product.offers;
    expect(!Array.isArray(product.offers), `${item.id}: Product has multiple Offer objects`, state);
    expect(hasType(offer, 'Offer'), `${item.id}: Product schema lacks a single Offer`, state);
    expect(!hasType(offer, 'AggregateOffer'), `${item.id}: Product schema uses AggregateOffer`, state);
    expect(Number(offer?.price) === numericPrice(item.price), `${item.id}: schema/feed price mismatch`, state);
    expect(offer?.priceCurrency === 'USD', `${item.id}: schema currency mismatch`, state);
    expect(offer?.url === item.link, `${item.id}: Offer URL mismatch`, state);
    const expectedAvailability = item.availability === 'out_of_stock'
      ? 'https://schema.org/OutOfStock'
      : 'https://schema.org/InStock';
    expect(offer?.availability === expectedAvailability, `${item.id}: schema availability mismatch`, state);
  }

  if (normalCart) {
    expect(!/data-k4-merchant-variant-selector|data-k4-merchant-offer-select|data-k4-order-selected-print|data-k4-selected-product/.test(html), `${item.id}: added Merchant selection UI remains`, state);
    expect(/<button\b[^>]*data-cart-btn[^>]*>\s*Order\s*<\/button>/i.test(html), `${item.id}: original Order button missing`, state);
    // This checks static HTML content, not whether the price is visible before
    // opening Order. Merchant price visibility remains a separate rollout gate.
    const amount = numericPrice(item.price);
    const htmlDollarAmounts = [...stripHtml(html).matchAll(/\$\s*([\d,]+(?:\.\d+)?)/g)]
      .map((match) => Number(match[1].replace(/,/g, '')));
    expect(htmlDollarAmounts.includes(amount), `${item.id}: catalog price $${amount} missing from HTML`, state);
    return;
  }
  const asideMatch = html.match(/<aside\b[^>]*data-k4-merchant-variant-selector[^>]*>[\s\S]*?<\/aside>/i);
  expect(Boolean(asideMatch), `${item.id}: missing initial merchant selector`, state);
  if (!asideMatch) return;
  const aside = asideMatch[0];
  const opening = aside.match(/^<aside\b[^>]*>/i)?.[0] || '';
  const asideAttrs = attributes(opening);
  const expectedKey = productKeyFromLink(item.link);
  expect(asideAttrs['data-product-key'] === expectedKey, `${item.id}: visible selected product key mismatch`, state);
  const formattedPrice = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(numericPrice(item.price));
  expect(stripHtml(aside).includes(formattedPrice), `${item.id}: visible selected price ${formattedPrice} missing`, state);

  const options = [...aside.matchAll(/<option\b[^>]*>/gi)].map((match) => ({
    attrs: attributes(match[0]),
    tag: match[0],
  }));
  const actualKeys = options.map((option) => option.attrs.value);
  const groupByKey = new Map(group.map((candidate) => [productKeyFromLink(candidate.link), candidate]));
  const expectedKeys = orderedKeys(groupByKey.keys());
  expect(JSON.stringify(actualKeys) === JSON.stringify(expectedKeys), `${item.id}: selector ordering/options mismatch`, state);
  const selected = options.filter((option) => Object.hasOwn(option.attrs, 'selected'));
  expect(selected.length === 1, `${item.id}: expected one selected option, found ${selected.length}`, state);
  expect(selected[0]?.attrs.value === expectedKey, `${item.id}: wrong option selected`, state);
  const absoluteMenuUrl = (value) => {
    try { return new URL(value, 'https://www.k4studios.com').href; } catch { return ''; }
  };
  expect(absoluteMenuUrl(selected[0]?.attrs['data-url']) === item.link, `${item.id}: selected option URL mismatch`, state);
  for (const option of options) {
    expect(groupByKey.get(option.attrs.value)?.link === absoluteMenuUrl(option.attrs['data-url']), `${item.id}: option URL mismatch for ${option.attrs.value}`, state);
  }
}

function verifyLegacyHtml({ item, html, state }) {
  expect(canonicalHref(html) === item.link, `${item.id}: legacy canonical mismatch`, state);
  const nodes = schemaNodes(html);
  expect(!nodes.some((node) => node?.__parseError), `${item.id}: legacy invalid JSON-LD`, state);
  const products = nodes.filter((node) => hasType(node, 'Product'));
  expect(products.length === 1, `${item.id}: legacy expected one Product schema, found ${products.length}`, state);
  const product = products[0];
  if (product) {
    expect(product.sku === item.id, `${item.id}: legacy Product sku mismatch`, state);
    const offer = Array.isArray(product.offers) ? product.offers[0] : product.offers;
    expect(!Array.isArray(product.offers), `${item.id}: legacy Product has multiple offers`, state);
    expect(hasType(offer, 'Offer'), `${item.id}: legacy single Offer missing`, state);
    expect(Number(offer?.price) === 25, `${item.id}: legacy schema price is not 25`, state);
    expect(offer?.priceCurrency === 'USD', `${item.id}: legacy schema currency mismatch`, state);
    expect(offer?.url === item.link, `${item.id}: legacy Offer URL mismatch`, state);
  }
  expect(!/data-k4-schema=["']artwork-license["']/i.test(html), `${item.id}: legacy license schema was not filtered`, state);
  expect(/\$25(?:\.00)?(?:\D|$)/.test(stripHtml(html)), `${item.id}: legacy HTML $25 price missing`, state);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const candidateXml = fs.readFileSync(options.candidate, 'utf8');
  const archiveXml = fs.readFileSync(options.archive, 'utf8');
  const candidate = parseFeed(candidateXml);
  const archive = parseFeed(archiveXml);
  const state = { failureCount: 0, failures: [] };
  const candidateById = new Map(candidate.map((item) => [item.id, item]));
  const archiveById = new Map(archive.map((item) => [item.id, item]));
  const groups = new Map();
  for (const item of candidate) {
    if (!groups.has(item.groupId)) groups.set(item.groupId, []);
    groups.get(item.groupId).push(item);
  }

  expect(sha256(archiveXml) === '02c390d5635deb41e62a7942498286f56aa565523b86ce771ce3fb2fee1a1955', 'Archived feed hash changed', state);
  expect(archive.length === 3088, `Archived feed count is ${archive.length}, expected 3088`, state);
  expect(new Set(candidate.map((item) => item.id)).size === candidate.length, 'Candidate contains duplicate IDs', state);
  expect(new Set(candidate.map((item) => item.link)).size === candidate.length, 'Candidate contains duplicate links', state);
  expect(candidate.every((item) => item.id && item.groupId && item.link && item.imageLink), 'Candidate has missing required identity fields', state);
  const sortedIds = [...candidate.map((item) => item.id)].sort((a, b) => a.localeCompare(b));
  expect(JSON.stringify(candidate.map((item) => item.id)) === JSON.stringify(sortedIds), 'Candidate feed IDs are not deterministically sorted', state);

  const retained = archive.filter((item) => candidateById.has(item.id));
  const deleted = archive.filter((item) => !candidateById.has(item.id));
  for (const oldItem of retained) {
    const next = candidateById.get(oldItem.id);
    expect(next.title === oldItem.title, `${oldItem.id}: retained title changed`, state);
    expect(next.imageLink === oldItem.imageLink, `${oldItem.id}: retained image link changed`, state);
    const expectedVariantLink = `${oldItem.link.replace(/-sketch$/i, '')}/print/sketch-5x7-pearl`;
    expect(next.link === expectedVariantLink, `${oldItem.id}: retained chapter link base changed`, state);
  }
  for (const oldItem of deleted) {
    const groupId = oldItem.id.replace(/-sketch$/i, '');
    const replacements = groups.get(groupId) || [];
    expect(replacements.some((item) => ['paper-limited', 'engrained'].includes(seriesClass(item))), `${oldItem.id}: deleted Sketch lacks a limited replacement lane`, state);
  }

  const laneStats = { open: 0, paperLimited: 0, engrained: 0, unknown: 0 };
  for (const item of candidate) {
    const kind = seriesClass(item);
    if (kind === 'open') laneStats.open += 1;
    else if (kind === 'paper-limited') laneStats.paperLimited += 1;
    else if (kind === 'engrained') laneStats.engrained += 1;
    else laneStats.unknown += 1;
  }
  for (const [groupId, items] of groups) {
    const classes = new Set(items.map(seriesClass));
    expect(!(classes.has('open') && (classes.has('paper-limited') || classes.has('engrained'))), `${groupId}: open and limited lanes mixed`, state);
  }

  const engrained = candidate.filter((item) => seriesClass(item) === 'engrained');
  const linkedEngrained = engrained.filter((item) => item.groupId !== item.id.replace(/-engrained$/i, ''));
  const standaloneEngrained = engrained.filter((item) => item.groupId === item.id.replace(/-engrained$/i, ''));
  expect(engrained.length === 47, `Expected 47 Engrained offers, found ${engrained.length}`, state);
  expect(linkedEngrained.length === 46, `Expected 46 linked Engrained offers, found ${linkedEngrained.length}`, state);
  expect(standaloneEngrained.length === 1 && standaloneEngrained[0]?.id === 'i-Spk5gdH-engrained', 'Standalone Engrained identity is not i-Spk5gdH', state);
  for (const item of engrained) {
    const woodId = item.id.replace(/-engrained$/i, '');
    const pathname = new URL(item.link).pathname;
    expect(pathname.includes(`/${woodId}/print/engrained-${woodId}`), `${item.id}: Engrained link does not stay on wood chapter`, state);
  }

  let inventoryCount = null;
  try {
    const { listMerchantLandingVariants } = await import('../src/data/commerce/merchantInventory.js');
    const inventory = listMerchantLandingVariants();
    inventoryCount = inventory.length;
    const inventoryById = new Map(inventory.map((entry) => [entry.offer.id, entry.offer]));
    expect(inventory.length === candidate.length, `Inventory/feed count mismatch: ${inventory.length}/${candidate.length}`, state);
    expect(inventoryById.size === inventory.length, 'Inventory contains duplicate IDs', state);
    for (const item of candidate) {
      const offer = inventoryById.get(item.id);
      expect(Boolean(offer), `${item.id}: feed item missing from shared inventory`, state);
      if (!offer) continue;
      expect(offer.link === item.link, `${item.id}: inventory/feed link mismatch`, state);
      expect(Number(offer.price) === numericPrice(item.price), `${item.id}: inventory/feed price mismatch`, state);
      expect(offer.groupId === item.groupId, `${item.id}: inventory/feed group mismatch`, state);
      expect(normalizeSize(offer.size) === normalizeSize(item.size), `${item.id}: inventory/feed size mismatch`, state);
    }
  } catch (error) {
    expect(false, `Unable to compare shared inventory: ${error.stack || error.message}`, state);
  }

  let checkedVariants = 0;
  for (const item of candidate) {
    const filename = artifactFileFor(item.link, options.dist);
    expect(fs.existsSync(filename), `${item.id}: physical variant file missing`, state);
    if (!fs.existsSync(filename)) continue;
    const html = fs.readFileSync(filename, 'utf8');
    expect(html.length > 0, `${item.id}: physical variant file empty`, state);
    verifyVariantHtml({ item, group: groups.get(item.groupId), html, state, normalCart:options.normalCart });
    checkedVariants += 1;
    if (checkedVariants % 1000 === 0) console.log(`[verify:merchant-flip] checked ${checkedVariants}/${candidate.length} candidate pages`);
  }

  let checkedLegacy = 0;
  for (const item of archive) {
    const filename = artifactFileFor(item.link, options.dist);
    expect(fs.existsSync(filename), `${item.id}: physical legacy bridge file missing`, state);
    if (!fs.existsSync(filename)) continue;
    const html = fs.readFileSync(filename, 'utf8');
    verifyLegacyHtml({ item, html, state });
    checkedLegacy += 1;
    if (checkedLegacy % 1000 === 0) console.log(`[verify:merchant-flip] checked ${checkedLegacy}/${archive.length} legacy pages`);
  }

  const edgeKnownStaticRoute = await verifyKnownStaticEdgeRoute(options.dist, state);

  const sampleIds = {
    open: 'i-C5ZGjMH',
    chronicle: 'i-DRBBHkV',
    legend: 'i-xpv7z8j',
    engrained: 'i-8Ddjt5W',
    openLandscape: 'i-wqJHvpV',
  };
  const samples = {};
  for (const [label, groupId] of Object.entries(sampleIds)) {
    const items = groups.get(groupId) || [];
    expect(items.length > 0, `Representative ${label} group ${groupId} is absent`, state);
    samples[label] = {
      groupId,
      offers: items.map((item) => ({ id: item.id, label: item.label, size: item.size, price: item.price, link: item.link })),
    };
  }

  const evidence = {
    generatedAt: new Date().toISOString(),
    gate: state.failureCount === 0 ? 'PASS' : 'FAIL',
    uiMode: options.normalCart ? 'normal-cart' : 'previous-selector',
    merchantSubmissionReady: false,
    priceVisibilityReview: options.normalCart ? 'pending within existing page design; HTML price checks are not visibility approval' : 'previous UI rejected by Wayne',
    inputs: {
      candidate: path.relative(REPO_ROOT, options.candidate),
      candidateSha256: sha256(candidateXml),
      archive: path.relative(REPO_ROOT, options.archive),
      archiveSha256: sha256(archiveXml),
      dist: path.relative(REPO_ROOT, options.dist),
    },
    counts: {
      archive: archive.length,
      candidate: candidate.length,
      retained: retained.length,
      deleted: deleted.length,
      added: candidate.length - retained.length,
      groups: groups.size,
      sharedInventory: inventoryCount,
      physicalCandidatePagesChecked: checkedVariants,
      physicalLegacyPagesChecked: checkedLegacy,
      ...laneStats,
      engrainedLinked: linkedEngrained.length,
      engrainedStandalone: standaloneEngrained.length,
    },
    samples,
    edgeKnownStaticRoute,
    failureCount: state.failureCount,
    failures: state.failures,
  };
  fs.mkdirSync(path.dirname(options.evidence), { recursive: true });
  fs.writeFileSync(options.evidence, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`[verify:merchant-flip] ${evidence.gate}: ${state.failureCount} failures; evidence ${path.relative(REPO_ROOT, options.evidence)}`);
  if (state.failureCount) process.exitCode = 1;
}

main().catch((error) => {
  console.error('[verify:merchant-flip] fatal:', error);
  process.exitCode = 1;
});
