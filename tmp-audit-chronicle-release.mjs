import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';

const origin = 'https://www.k4studios.com';
const commerceBase = 'https://k4-commerce-live.wayneheim.workers.dev';
const eligiblePath = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color/i-ncFcHDM';
const openPath = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Black-White/i-DLnxMgZ';
const productKey = 'chronicle-11x17-cotton-rag';
const cartKey = 'k4-native-cart-v1';
const checkoutContact = { buyer: { name: 'K4 Deployment Audit', email: 'audit@example.com', phone: '2025550147' }, shippingAddress: { addressLine1: '1 Audit Lane', city: 'Chardon', stateCode: 'OH', postalCode: '44024', countryCode: 'US' } };
const report = { auditedAt: new Date().toISOString(), checks: [] };
const pass = (check, details = {}) => { const entry = { check, ...details }; report.checks.push(entry); console.log(JSON.stringify(entry)); };

async function request(path, options = {}) {
  const response = await fetch(path, { ...options, signal: AbortSignal.timeout(45000), headers: { 'cache-control': 'no-cache', ...options.headers } });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { response, data };
}

const [pricing, registry, series] = await Promise.all([
  request(`${origin}/pricingConfig.json?audit=${Date.now()}`),
  request(`${origin}/data/seriesRegistry.json?audit=${Date.now()}`),
  request(`${origin}/Other/Series?audit=${Date.now()}`),
]);
assert.equal(pricing.response.status, 200);
assert.equal(pricing.data.pricing.chronicle['11" x 17"'], 500);
assert.equal(Object.keys(pricing.data.pricing.chronicle).length, 3);
assert.equal(registry.response.status, 200);
let eligible = 0, excluded = 0;
for (const record of Object.values(registry.data.series)) {
  if (!record.tiers?.includes('chronicle')) continue;
  if (record.excludeSizes?.chronicle?.includes('16" x 20"')) {
    assert.ok(record.excludeSizes.chronicle.includes('11" x 17"'), record.title);
    excluded++;
  } else {
    assert.ok(!record.excludeSizes?.chronicle?.includes('11" x 17"'), record.title);
    assert.equal(record.editionData.chronicle.artistProofsBySize['11" x 17"'].reserved, 1, record.title);
    eligible++;
  }
}
assert.equal(eligible, 510);
assert.equal(excluded, 11);
assert.equal(series.response.status, 200);
assert.ok(series.data.includes('When all listed sizes are offered:'));
assert.ok(!series.data.includes('When all three sizes are offered:'));
pass('Live pricing, backfill and Series copy', { eligible, excluded });

const [verified, rejected, config] = await Promise.all([
  request(`${commerceBase}/quote`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ ...checkoutContact, items: [{ imageId: 'i-ncFcHDM', productKey, quantity: 1, unitPrice: 1 }] }) }),
  request(`${commerceBase}/quote`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ ...checkoutContact, items: [{ imageId: 'i-DLnxMgZ', productKey, quantity: 1 }] }) }),
  request(`${commerceBase}/config`),
]);
assert.equal(verified.response.status, 200, JSON.stringify(verified.data));
assert.equal(verified.data.items[0].unitPriceCents, 50000);
assert.equal(verified.data.items[0].editionLimit, 40);
assert.equal(rejected.response.status, 400);
assert.equal(config.data.mode, 'live');
assert.equal(config.data.configured, true);
pass('Server enforces $500, edition of 40, and artwork exclusions');

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(40000);
  let attemptedOrders = 0;
  await page.route(`${commerceBase}/orders**`, route => { attemptedOrders++; return route.abort(); });
  await page.goto(`${origin}${eligiblePath}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('astro-island[component-url*="ChapterGalleryDirect"]:not([ssr])').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: 'Order', exact: true }).first().click();
  const modal = page.locator('[data-k4-native-collection-cart]');
  await modal.waitFor();
  const row = size => modal.locator('[data-k4-product-option]').filter({ hasText: size });
  assert.ok((await row('11" x 17"').innerText()).includes('Edition of 40 + 1 AP'));
  assert.ok((await row('11" x 17"').innerText()).includes('$500'));
  await row('11" x 17"').getByRole('button', { name: 'Add to Cart', exact: true }).click();
  await row('16" x 20"').getByRole('button', { name: 'Add to Cart', exact: true }).click();
  await page.goto(`${origin}/cart`, { waitUntil: 'domcontentloaded' });
  const items = page.getByRole('region', { name: 'Cart items' }).locator('article');
  await items.first().waitFor();
  assert.equal(await items.count(), 2);
  const small = items.filter({ hasText: '11" x 17"' });
  await small.getByRole('button', { name: 'Increase quantity', exact: true }).click();
  let cart = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), cartKey);
  assert.equal(cart.items.find(item => item.productKey === productKey).quantity, 2);
  assert.equal(cart.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0), 2100);
  pass('Live cart adds distinct sizes and updates quantities', { subtotalCents: 210000 });

  await page.getByRole('button', { name: 'Continue to Secure Checkout', exact: true }).click();
  for (const [name, value] of Object.entries({ name: 'K4 Deployment Audit', email: 'audit@example.com', phone: '2025550147', addressLine1: '1 Audit Lane', city: 'Chardon', postalCode: '44024' })) {
    await page.locator(`input[name="${name}"]`).fill(value);
  }
  await page.locator('select[name="stateCode"]').selectOption('OH');
  const quoteResponse = page.waitForResponse(response => response.url() === `${commerceBase}/quote` && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Calculate Shipping & Tax', exact: true }).click();
  const quoteResult = await quoteResponse;
  const quote = await quoteResult.json();
  assert.equal(quoteResult.status(), 200, JSON.stringify(quote));
  assert.equal(quote.merchandiseSubtotalCents, 210000);
  assert.equal(quote.items.find(item => item.productKey === productKey).unitPriceCents, 50000);
  assert.equal(quote.items.find(item => item.productKey === productKey).editionLimit, 40);
  assert.equal(quote.totalCents, quote.merchandiseCents + quote.shippingCents + quote.taxCents);
  await page.locator('paypal-button').waitFor({ state: 'attached', timeout: 45000 });
  pass('Live checkout quotes shipping/tax and renders PayPal payment control', { merchandiseCents: quote.merchandiseCents, shippingCents: quote.shippingCents, taxCents: quote.taxCents, totalCents: quote.totalCents });
  await page.screenshot({ path: 'tmp-chronicle-checkout-audit.png', fullPage: true });

  await items.filter({ hasText: '16" x 20"' }).getByRole('button', { name: /Remove/ }).click();
  cart = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), cartKey);
  assert.equal(cart.items.length, 1);
  await small.getByRole('button', { name: /Remove/ }).click();
  await page.getByRole('heading', { name: 'Your cart is waiting for a story.', exact: true }).waitFor();
  pass('Live cart removes items and returns to empty state');

  await page.goto(`${origin}${openPath}`, { waitUntil: 'domcontentloaded' });
  await page.locator('astro-island[component-url*="ChapterGalleryDirect"]:not([ssr])').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: 'Order', exact: true }).first().click();
  await modal.waitFor();
  await modal.locator('[data-k4-product-option]').first().waitFor();
  assert.equal(await modal.locator('[data-k4-product-option]').count(), 3);
  assert.equal(await row('11" x 17"').count(), 0);
  for (const price of ['$25', '$75', '$150']) assert.ok((await modal.innerText()).includes(price));
  pass('Previously disabled Chronicle artwork offers its three open-edition products');
  assert.equal(attemptedOrders, 0);
  report.status = 'passed';
  report.ordersCreated = 0;
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  throw error;
} finally {
  fs.writeFileSync('tmp-chronicle-live-audit.json', JSON.stringify(report, null, 2));
  await browser.close();
}
