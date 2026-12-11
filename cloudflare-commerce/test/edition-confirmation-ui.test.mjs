import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

test('the buyer confirms the edition before either payment button can use the prepared order', async () => {
  const result = await build({
    stdin: { resolveDir: process.cwd(), loader: 'jsx', contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import Checkout from './src/components/commerce/PayPalSandboxCheckout.jsx';
      const cart = { updatedAt: 'fixture', items: [{ productKey: 'legend-40x60-cotton-rag', imageId: 'i-fixture', imageTitle: 'Test print', quantity: 1 }] };
      window.startedPayments = [];
      const session = method => ({ start: async (_options, order) => window.startedPayments.push({ method, ...await order }) });
      window.paypal = { createInstance: async () => ({
        findEligibleMethods: async () => ({ isEligible: () => true }),
        createPayPalOneTimePaymentSession: () => session('paypal'),
        createPayPalGuestOneTimePaymentSession: () => session('card'),
      }) };
      createRoot(document.getElementById('app')).render(<Checkout cart={cart} />);
    ` }, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
    tsconfigRaw: { compilerOptions: {} }, define: { 'import.meta.env.PUBLIC_K4_COMMERCE_API_BASE': '"https://commerce.test"' },
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    const created = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.host === 'ui.test') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="app"></div>' });
      if (url.host !== 'commerce.test') return route.abort();
      if (url.pathname === '/config') return route.fulfill({ json: { mode: 'sandbox', configured: true, clientId: 'fixture' } });
      if (url.pathname === '/quote') return route.fulfill({ json: {
        merchandiseCents: 500000, shippingCents: 15000, taxCents: 0, totalCents: 515000, tax: { ratePercent: 0 },
        editionConfirmation: { token: 'fixture.signed', items: [{ title: 'Test print', size: '40 x 60', quantity: 1,
          inventoryKey: 'series:fixture:legend:40x60', editionLimit: 5, sold: 4, available: 1, readyToShip: 1, numbers: [5] }] },
      } });
      if (url.pathname === '/orders') {
        created.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: { orderId: 'prepared-fixture-order', holdExpiresAt: new Date(Date.now() + 600000).toISOString() } });
      }
      return route.abort();
    });

    await page.goto('https://ui.test/');
    await page.addScriptTag({ content: result.outputFiles[0].text });
    await page.getByRole('button', { name: 'Continue to Secure Checkout' }).click();
    for (const [placeholder, value] of [['Full name', 'Test Buyer'], ['Email', 'buyer@example.test'],
      ['Phone number', '2165550100'], ['Street address', '123 Test St'], ['City', 'Test'], ['ZIP', '44101']]) {
      await page.getByPlaceholder(placeholder, { exact: true }).fill(value);
    }
    await page.getByRole('button', { name: 'Calculate Shipping & Tax' }).click();
    await page.getByText('Edition #5 of 5', { exact: true }).waitFor();
    assert.equal(await page.locator('paypal-button,paypal-basic-card-button').count(), 0);
    assert.equal(created.length, 0);
    await page.getByRole('button', { name: 'Confirm edition', exact: true }).click();
    await page.getByText('Edition confirmed', { exact: true }).waitFor();
    await page.locator('paypal-button').evaluate(element => element.click());
    await page.locator('paypal-basic-card-button').evaluate(element => element.click());
    await page.waitForFunction(() => window.startedPayments.length === 2);
    assert.deepEqual(await page.evaluate(() => window.startedPayments), [
      { method: 'paypal', orderId: 'prepared-fixture-order' }, { method: 'card', orderId: 'prepared-fixture-order' },
    ]);
    assert.equal(created.length, 1);
    assert.equal(created[0].editionConfirmationToken, 'fixture.signed');
    await page.getByPlaceholder('ZIP', { exact: true }).fill('44102');
    assert.equal(await page.locator('paypal-button,paypal-basic-card-button').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
