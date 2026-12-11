// Isolated browser checks: no application admin saves, analytics, or acquisition.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { controlDevelopmentTestRequests } from './lib/dev-test-requests.mjs';

test('browser layout mode substitutes photographs and suppresses fetch/beacon tracking', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    let escaped = 0;
    await context.route('**/*', route => {
      if (route.request().url() === 'https://fixture.test/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><img src="https://www.k4studios.com/img/i-gJ9dPt9/s.webp">' });
      escaped++; return route.abort();
    });
    const counts = await controlDevelopmentTestRequests(context);
    const page = await context.newPage();
    await page.goto('https://fixture.test/');
    await page.locator('img').evaluate(image => image.decode());
    assert.equal(await page.locator('img').evaluate(image => image.naturalWidth), 400);
    await page.evaluate(async () => {
      await fetch('https://edge.k4studios.com/__k4e', { method: 'POST', mode: 'no-cors', body: '{}' });
      await fetch('https://www.k4studios.com/__k4img/view', { method: 'POST', mode: 'no-cors', body: '{}' });
      navigator.sendBeacon('https://edge.k4studios.com/_state', 'test');
    });
    await page.waitForFunction(() => document.images[0].complete);
    for (let n = 0; n < 30 && counts.trackingBlocked < 3; n++) await page.waitForTimeout(25);
    assert.equal(escaped, 0); assert.equal(counts.imagesBlocked, 1); assert.equal(counts.trackingBlocked, 3);
    console.log(JSON.stringify({ browserRequestControls: counts, escaped }));
    await context.close();
  } finally { await browser.close(); }
});

// Explicit opt-in: two localhost reads of ONE approved photograph. The server
// cache may make one cold production request; the normal test run makes none.
test('one allowlisted photograph decodes through both localhost cache adapters', { skip: process.env.K4_DEV_CACHE_LIVE_CHECK !== '1' }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const urls = [8888, 4321].map(port => 'http://localhost:' + port + '/img/i-gJ9dPt9/s.webp?__k4delivery=r2-20261129');
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const counts = await controlDevelopmentTestRequests(context, { images: 'live', allowImages: urls });
    const page = await context.newPage();
    for (const url of urls) {
      const response = page.waitForResponse(url);
      await page.setContent('<img src="' + url + '">');
      await page.locator('img').evaluate(image => image.decode());
      const result = await response;
      assert.equal(result.status(), 200); assert.equal(result.headers()['x-k4-dev-cache'], 'HIT');
      assert.ok(await page.locator('img').evaluate(image => image.naturalWidth > 32 && image.naturalHeight > 32));
    }
    assert.equal(counts.imagesAllowed, 2); assert.equal(counts.trackingBlocked, 0);
    console.log(JSON.stringify({ realPhotograph: 'i-gJ9dPt9', localhostPorts: [8888, 4321], counts }));
    await context.close();
  } finally { await browser.close(); }
});
