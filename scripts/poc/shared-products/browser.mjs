import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { root, output, getProofCases } from './models.mjs';
import { legacyPrintRedirect } from '../../../src/lib/commerce/sharedProductGroup.mjs';
const cases = await getProofCases();
const fullRelease=Boolean(process.env.K4_BROWSER_ARTIFACT);
const artifact=fullRelease?path.resolve(process.env.K4_BROWSER_ARTIFACT):path.join(output,'dist');
const legacyTargets = new Map(cases.filter(proof => proof.legacy).map(proof => [
  proof.legacy.route + '/print/' + proof.group.offers.at(-1).productKey, proof.route,
]));
let origin;
const server = http.createServer((request, response) => {
  const url = new URL(request.url, origin);
  const redirect = legacyPrintRedirect(url.href, legacyTargets.get(url.pathname));
  if (redirect) { response.writeHead(301, { location: redirect }).end(); return; }
  const directory = artifact;
  let file = path.resolve(directory, '.' + decodeURIComponent(url.pathname));
  if (!file.startsWith(directory + path.sep)) { response.writeHead(400).end(); return; }
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    response.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
origin = 'http://127.0.0.1:' + server.address().port;
const registry = JSON.parse(fs.readFileSync(path.join(root, 'public/data/seriesRegistry.json')));
const result = { checkedAt: new Date().toISOString(), hostedFunctionInvocations: 0, outboundRequests: 0,
  imageDelivery: 'Offline placeholders for interaction tests; real-photo validation is reported separately.', checks: [], errors: [], passed: false };
const browser = await chromium.launch({ headless: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
async function session({ baseline = false, mobile = false, redirects = false, graduation = null, livePrice = null } = {}) {
  const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1100 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36' });
  await context.addInitScript(() => {
    // Exercise the normal analytics path against local intercepted sinks only.
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    window.__priceObservations = [];
    new MutationObserver(() => {
      const node = document.querySelector('[data-k4-selected-print] [data-k4-selected-price]');
      if (node) window.__priceObservations.push(node.textContent);
    }).observe(document, { childList: true, subtree: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: text => { window.__copiedUrl = text; return Promise.resolve(); } } });
  });
  const events = [], requests = [];
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()); requests.push(url.pathname);
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body),
      headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' } });
    if (/__k4e|__k4track|edge-event|_state|share-notify/.test(url.pathname)) {
      if (request.method() === 'POST') { try { events.push(JSON.parse(request.postData() || '{}')); } catch {} }
      await route.fulfill({ status: 204, body: '', headers: { 'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type' } }); return;
    }
    if (request.resourceType() === 'image') {
      await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#ddd"/></svg>' }); return;
    }
    if (url.pathname === '/config') { await json({ expeditionPricesCents: livePrice || {} }); return; }
    if (url.pathname.startsWith('/.netlify/functions/seriesRegistry')) {
      const id = url.searchParams.get('imageId');
      const key = Object.keys(registry.images).find(key => key.startsWith(id + ':'));
      await json(id ? { series: registry.series[registry.images[key]] } : registry); return;
    }
    if (url.pathname.startsWith('/expedition-graduations/') && graduation) {
      await json({ graduated: { [graduation.imageId]: '2026-12-07' }, href: graduation.href }); return;
    }
    if (url.origin !== origin) { await route.fulfill({ status: 204, body: '' }); return; }
    if (redirects && url.pathname.includes('/print/')) {
      await route.continue(); return;
    }
    // Keep reproduction on the untouched pre-fix artifact, even after a normal
    // build has regenerated the root dist with the independent modal correction.
    const directory = path.resolve(baseline ? path.join(root, 'tmp/merchant-feed-flip-preview/dist') : artifact);
    let file = path.resolve(directory, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(directory + path.sep)) { await route.fulfill({ status: 400 }); return; }
    try { if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); }
    catch { file = path.join(root, 'public', url.pathname.replace(/^\//, '')); }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { await route.fulfill({ status: 404, body: '' }); return; }
    await route.fulfill({ status: 200, contentType: mime[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.dismiss());
  return { page, context, events, errors, requests };
}
async function open(page, url) {
  const response = await page.goto(origin + url, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  // Off-screen client:visible islands intentionally remain server-rendered.
  // Wait for eager hydration; individual interactions scroll/hydrate lazy UI.
  try {await page.waitForFunction(() => !document.querySelector('astro-island[ssr]:not([client="visible"])'), null, { timeout: 20000 });}
  catch(error){console.error('Pending hydration:',JSON.stringify(await page.locator('astro-island[ssr]').evaluateAll(nodes=>nodes.map(node=>({component:node.getAttribute('component-url'),client:node.getAttribute('client')})))));throw error;}
  return response;
}
async function check(name, task) {
  if(process.env.K4_BROWSER_FILTER&&!name.includes(process.env.K4_BROWSER_FILTER))return;
  await task(); result.checks.push({ name, passed: true }); console.log('PASS ' + name);
}
try {
  const ordinary = cases.find(x => x.lane === 'foundation');
  const paper = cases.filter(x => !x.fixture && !x.expeditionSlug);
  await check('Existing production artifact reproduces missing modal selection', async () => {
    const test = await session({ baseline: true });
    const key = ordinary.group.offers.at(-1).productKey;
    await open(test.page, ordinary.route + '/print/' + key);
    await test.page.locator('[data-cart-btn]:visible').first().click();
    await test.page.locator('[data-k4-native-collection-cart]').waitFor({ state: 'visible' });
    assert.equal(await test.page.locator('[data-k4-modal-selected-print]').count(), 0);
    await test.context.close();
  });
  for (const proof of paper) for (const offer of proof.group.offers) {
    await check(`${proof.lane}: ${offer.productKey}`, async () => {
      const test = await session();
      const url = proof.route + '?print=' + encodeURIComponent(offer.productKey) + '&utm_source=google&gclid=poc';
      const response = await open(test.page, url);
      const canonical = await test.page.locator('link[rel="canonical"]').getAttribute('href');
      assert.equal(canonical, proof.group.canonicalUrl);
      await test.page.locator('[data-k4-selected-print][data-selection-status="selected"]').waitFor();
      const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: offer.currency }).format(offer.price);
      assert.equal((await test.page.locator('[data-k4-selected-print] [data-k4-selected-price]').innerText()).trim(), amount);
      assert.ok((await test.page.evaluate(() => window.__priceObservations)).every(value => value === amount), 'No incorrect initial selected price');
      assert.equal(new URL(test.page.url()).searchParams.get('gclid'), 'poc');
      await test.page.locator('[data-cart-btn]:visible').first().click();
      const dialog = test.page.locator('[data-k4-native-collection-cart]'); await dialog.waitFor();
      assert.equal((await dialog.locator('[data-k4-modal-selected-print] [data-k4-selected-price]').innerText()).trim(), amount);
      await dialog.getByLabel('Selected print quantity').fill('1');
      await dialog.getByRole('button', { name: 'Add selected print to cart', exact: true }).click();
      await test.page.waitForFunction(() => JSON.parse(localStorage.getItem('k4-native-cart-v1') || '{}').items?.length === 1);
      const item = await test.page.evaluate(() => JSON.parse(localStorage.getItem('k4-native-cart-v1')).items[0]);
      assert.equal(item.productKey, offer.productKey); assert.equal(item.unitPrice, offer.price);
      assert.equal(item.imageId, offer.cartImage?.id || proof.image.id); assert.equal(item.size, offer.size); assert.equal(item.finish, offer.finish);
      await dialog.getByRole('button', { name: /View cart with/ }).click();
      await dialog.getByRole('heading', { name: 'Your Cart', exact: true }).waitFor();
      const html = await response.text();
      const initial = fs.readFileSync(path.join(artifact, proof.route, 'index.html'), 'utf8');
      assert.equal(crypto.createHash('sha256').update(html).digest('hex'), crypto.createHash('sha256').update(initial).digest('hex'));
      assert.equal(test.errors.length, 0, test.errors.join('\n'));
      await test.page.waitForTimeout(100);
      assert.equal(test.events.filter(x => x.event === 'chapter_view').length, 1, 'One chapter event on entry');
      assert.equal(test.events.filter(x => x.event === 'native_cart_add').length, 1, 'One cart-add event');
      assert.ok(test.events.filter(x => x.event === 'native_cart_add').every(x => x.utm_source === 'google'));
      (result.analyticsChecks ||= []).push({ productKey: offer.productKey, chapterEvents: 1, cartAddEvents: 1, utmSource: 'google' });
      result.lastAnalytics = test.events.map(x => ({ event: x.event, page_path: x.page_path, utm_source: x.utm_source, gclid: x.gclid }));
      await test.context.close();
    });
  }
  for (const lane of fullRelease?[]:['sold-out', 'retired']) await check(lane + ' does not select a replacement or add a cart item', async () => {
    const proof = cases.find(x => x.lane === lane), test = await session();
    const key = cases.find(x => x.lane === 'chronicle').group.offers[0].productKey;
    await open(test.page, proof.route + '?print=' + key);
    await test.page.locator('[data-k4-selected-print]').waitFor();
    assert.notEqual(await test.page.locator('[data-k4-selected-print]').getAttribute('data-selection-status'), 'selected');
    await test.page.locator('[data-cart-btn]:visible').first().click();
    assert.equal(await test.page.locator('[data-k4-native-collection-cart]').count(), 0);
    assert.equal(await test.page.evaluate(() => localStorage.getItem('k4-native-cart-v1')), null);
    await test.context.close();
  });
  await check('Ordinary entry has no selected offer or new purchasing UI', async () => {
    const test = await session(); await open(test.page, ordinary.route);
    assert.equal(await test.page.locator('[data-k4-selected-print]').count(), 0);
    assert.equal(await test.page.locator('[data-k4-print-pending]:visible').count(), 0);
    assert.equal((await test.page.locator('[data-cart-btn]:visible').first().innerText()).trim(), 'Order');
    await test.page.locator('[data-cart-btn]:visible').first().click();
    await test.page.locator('[data-k4-native-collection-cart]').waitFor();
    assert.equal(await test.page.locator('[data-k4-modal-selected-print]').count(), 0);
    await test.context.close();
  });
  for (const proof of paper.filter(x => !fullRelease&&['foundation', 'engrained'].includes(x.lane))) await check('Independent legacy modal fix: ' + proof.lane, async () => {
    const test = await session(), offer = proof.group.offers.at(-1);
    const pathname = (proof.legacy?.route || proof.route) + '/print/' + offer.productKey;
    await open(test.page, pathname); assert.equal(new URL(test.page.url()).pathname, pathname);
    await test.page.locator('[data-cart-btn]:visible').first().click();
    const selected = test.page.locator('[data-k4-modal-selected-print]'); await selected.waitFor();
    await selected.getByRole('button', { name: 'Add selected print to cart', exact: true }).click();
    await test.page.waitForFunction(() => JSON.parse(localStorage.getItem('k4-native-cart-v1') || '{}').items?.length === 1);
    const item = await test.page.evaluate(() => JSON.parse(localStorage.getItem('k4-native-cart-v1')).items[0]);
    assert.equal(item.productKey, offer.productKey); assert.equal(item.unitPrice, offer.price);
    await test.context.close();
  });
  await check('Compatibility redirect preserves attribution and selects the same product', async () => {
    const test = await session({ redirects: true }), offer = ordinary.group.offers.at(-1);
    await open(test.page, ordinary.route + '/print/' + offer.productKey + '?utm_source=google&gclid=poc');
    assert.equal(new URL(test.page.url()).pathname, ordinary.route);
    assert.equal(new URL(test.page.url()).searchParams.get('print'), offer.productKey);
    assert.equal(new URL(test.page.url()).searchParams.get('gclid'), 'poc');
    await test.page.locator('[data-k4-selected-print][data-selection-status="selected"]').waitFor();
    await test.context.close();
  });
  await check('Linked Engrained redirect selects its wood product on the shared family canonical', async () => {
    const proof = paper.find(x => x.lane === 'engrained'), offer = proof.group.offers.at(-1);
    const test = await session({ redirects: true });
    await open(test.page, proof.legacy.route + '/print/' + offer.productKey + '?utm_source=google&gclid=wood');
    assert.equal(new URL(test.page.url()).pathname, proof.route);
    assert.equal(new URL(test.page.url()).searchParams.get('print'), offer.productKey);
    assert.equal(new URL(test.page.url()).searchParams.get('gclid'), 'wood');
    await test.page.locator('[data-k4-selected-print][data-selection-status="selected"]').waitFor();
    await test.page.locator('[data-cart-btn]:visible').first().click();
    await test.page.locator('[data-k4-modal-selected-print]').getByRole('button', { name: 'Add selected print to cart', exact: true }).click();
    await test.page.waitForFunction(() => JSON.parse(localStorage.getItem('k4-native-cart-v1') || '{}').items?.length === 1);
    const item = await test.page.evaluate(() => JSON.parse(localStorage.getItem('k4-native-cart-v1')).items[0]);
    assert.equal(item.imageId, offer.cartImage.id);
    assert.equal(item.productKey, offer.productKey);
    await test.context.close();
  });
  await check('Mobile selection, sharing and back/forward preserve product context', async () => {
    const test = await session({ mobile: true }), offers = ordinary.group.offers;
    await open(test.page, ordinary.route + '?print=' + offers[0].productKey + '&utm_source=google&gclid=poc#details');
    await test.page.locator('[data-k4-selected-print]').waitFor();
    await test.page.evaluate(key => { const url = new URL(location.href); url.searchParams.set('print', key); history.pushState({}, '', url); dispatchEvent(new PopStateEvent('popstate')); }, offers[1].productKey);
    await test.page.waitForFunction(price => document.querySelector('[data-k4-selected-print] [data-k4-selected-price]')?.textContent === price, '$75.00');
    await test.page.goBack();
    await test.page.waitForFunction(() => document.querySelector('[data-k4-selected-print] [data-k4-selected-price]')?.textContent === '$25.00');
    await test.page.goForward();
    await test.page.waitForFunction(() => document.querySelector('[data-k4-selected-print] [data-k4-selected-price]')?.textContent === '$75.00');
    await test.page.locator('[data-share-btn]').scrollIntoViewIfNeeded();
    await test.page.waitForFunction(()=>!document.querySelector('astro-island[component-url*="ShareDrawer"][ssr]'));
    await test.page.locator('[data-share-btn]').click();
    await test.page.getByTitle('Copy link', { exact: true }).click();
    assert.equal(new URL(await test.page.evaluate(() => window.__copiedUrl)).searchParams.get('print'), offers[1].productKey);
    assert.equal(new URL(test.page.url()).searchParams.get('gclid'), 'poc');
    assert.equal(test.errors.length, 0, test.errors.join('\n'));
    await test.context.close();
  });
  await check('Chapter navigation clears selection while retaining campaign parameters', async () => {
    const test = await session(), offer = ordinary.group.offers[0];
    await open(test.page, ordinary.route + '?print=' + offer.productKey + '&utm_source=google&gclid=poc');
    await test.page.locator('[data-k4-selected-print]').waitFor();
    await test.page.locator('[data-next-btn]:visible').first().click();
    await test.page.waitForFunction(() => !new URL(location.href).searchParams.has('print'));
    assert.equal(new URL(test.page.url()).searchParams.get('gclid'), 'poc');
    assert.equal(await test.page.locator('[data-k4-selected-print]').count(), 0);
    await test.context.close();
  });
  await check('Existing Expedition pricing changes reach its exact cart product without entering Merchant', async () => {
    const proof = cases.find(x => x.lane === 'expedition');
    const test = await session({ livePrice: { 'foundation-11x14-pearl': 7600 } });
    await open(test.page, proof.galleryPath + '?utm_source=google');
    const buttons = test.page.locator('[data-lightbox-open]:not([disabled])');
    await buttons.first().waitFor();
    const button = buttons.first(), imageId = 'i-' + await button.getAttribute('data-image-id');
    assert.ok((await button.getAttribute('data-large-src')).startsWith('https://photos.smugmug.com/'), 'Unregistered Expedition photos retain public delivery URLs');
    await button.click(); await test.page.locator('[data-lightbox-order]').click();
    const dialog = test.page.locator('[aria-labelledby="expedition-order-title"]'); await dialog.waitFor();
    const row = dialog.locator('article').last(); await row.getByText('$76.00', { exact: true }).waitFor();
    await row.getByRole('button', { name: 'Add to Cart', exact: true }).click();
    await test.page.waitForFunction(() => JSON.parse(localStorage.getItem('k4-native-cart-v1') || '{}').items?.length === 1);
    const item = await test.page.evaluate(() => JSON.parse(localStorage.getItem('k4-native-cart-v1')).items[0]);
    assert.equal(item.productKey, `expedition-${proof.expeditionSlug}-foundation-11x14-pearl`);
    assert.equal(item.imageId, imageId); assert.equal(item.unitPrice, 76); assert.equal(item.catalogScope, 'expedition');
    assert.equal(test.errors.length, 0, test.errors.join('\n'));
    result.expedition = { productKey: item.productKey, changedPrice: item.unitPrice, merchantIncluded: false };
    await test.context.close();
  });
  await check('Existing Expedition Graduation UI removes the old purchase entry', async () => {
    const proof = cases.find(x => x.lane === 'expedition');
    const saved = JSON.parse(fs.readFileSync(path.join(root, 'src/data/Other/Expeditions/gallerySnapshots.generated.json')));
    const id = 'i-' + saved.galleries[proof.expeditionSlug].images[0].key;
    const test = await session({ graduation: { imageId: id, href: '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West' } });
    await open(test.page, proof.galleryPath);
    await test.page.locator('.image-grid[data-release-status="ready"]').waitFor();
    const released = test.page.locator(`[data-image-id="${id.slice(2)}"][data-released-url]`);
    assert.equal(await released.evaluate(node => node.tagName), 'A');
    assert.ok((await released.getAttribute('href')).startsWith('/Galleries/'));
    assert.equal(await released.getAttribute('data-lightbox-open'), null);
    await test.context.close();
  });
  result.passed = true;
} catch (error) { result.failure = String(error.stack || error); process.exitCode = 1; console.error(result.failure); }
finally {
  fs.writeFileSync(path.join(root, process.env.K4_BROWSER_REPORT || (fullRelease?'docs/merchant-full-release-browser-2026-12-07.json':'docs/shared-product-group-proof-browser-2026-12-07.json')), JSON.stringify(result, null, 2) + '\n');
  await browser.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
