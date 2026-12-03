// Runs the actual editor and actual batch handlers. All gallery/registry files
// are in memory, including the deliberate reload during the first file commit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createBatchFixture, fixtureDataset } from './helpers/gallery-editor-batch-fixture.mjs';

test('Save All saves ten queued images even when the editor reloads during commit', { timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    let reloadOnCommit = false;
    let reloads = 0;
    let batchRequests = 0;
    let finishBatch;
    const completed = new Promise(resolve => { finishBatch = resolve; });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const api = createBatchFixture({ onWrite: async filename => {
      if (reloadOnCommit && filename === api.registryPath) {
        reloadOnCommit = false;
        reloads++;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => document.querySelector('input[readonly]')?.value === 'batch-10');
      }
    } });
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== 'http://127.0.0.1:4321') return route.abort();
      if (url.pathname.endsWith('/updateGalleryItem') && request.method() === 'POST') {
        assert.equal(request.postDataJSON().action, 'saveEditorBatch');
        batchRequests++;
        const response = await api.handler({ httpMethod: 'POST', body: request.postData() });
        finishBatch(response);
        try { await route.fulfill({ status: response.statusCode, contentType: 'application/json', body: response.body }); } catch { /* Original browser request was destroyed by reload. */ }
        return;
      }
      if (url.pathname.endsWith('/seriesRegistry')) {
        assert.equal(request.method(), 'GET', 'All writes must use the one batch request');
        const registry = api.readRegistry();
        return route.fulfill({ json: url.searchParams.has('imageId') ? { series: registry.series[url.searchParams.get('imageId')] } : registry });
      }
      if (url.pathname.startsWith('/.netlify/functions/')) return route.fulfill({ json: { ok: true, images: {} } });
      if (url.pathname === fixtureDataset && url.searchParams.has('_t')) return route.fulfill({ contentType: 'text/javascript', body: api.files.get(api.galleryPath) });
      return route.continue();
    });
    await page.goto(`http://127.0.0.1:4321/admin/GalleryEditor?file=${encodeURIComponent(fixtureDataset)}`);
    await page.waitForFunction(() => document.querySelector('input[readonly]')?.value === 'batch-1');
    await page.getByRole('button', { name: 'Make Data Backup' }).click();
    await page.getByText('Editing unlocked', { exact: false }).waitFor();
    await page.getByLabel('Auto-save on nav').uncheck();
    const field = label => page.locator('label').filter({ hasText: new RegExp(`^${label}$`) }).locator('..').locator('input,textarea').first();
    for (let index = 1; index <= 10; index++) {
      await field('Alt Text').fill(`Saved alt ${index}`);
      await field('Keywords \\(comma separated\\)').fill(`new, chapter-${index}`);
      await page.locator('input[placeholder="e.g. 2024"]').fill(`${2009 + index}`);
      if (index < 10) {
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page.waitForFunction(expected => document.querySelector('input[readonly]')?.value === expected, `batch-${index + 1}`);
      }
    }
    reloadOnCommit = true;
    await page.getByRole('button', { name: 'Save All Changes (10)', exact: true }).click();
    const response = await completed;
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(batchRequests, 1);
    assert.equal(reloads, 1);
    const saved = await api.readRecords();
    const registry = api.readRegistry();
    for (let index = 1; index <= 10; index++) {
      assert.equal(saved[index - 1].alt, `Saved alt ${index}`);
      assert.deepEqual(saved[index - 1].keywords, ['new', `chapter-${index}`]);
      assert.equal(registry.series[`batch-${index}`].yearCreated, `${2009 + index}`);
    }
    await page.reload();
    await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor();
    const jump = page.locator('input[placeholder="#"]');
    await jump.fill('1'); await jump.press('Enter');
    await page.waitForFunction(() => document.querySelector('input[readonly]')?.value === 'batch-1');
    assert.equal(await field('Alt Text').inputValue(), 'Saved alt 1');
    assert.equal(await page.locator('input[placeholder="e.g. 2024"]').inputValue(), '2010');
    await jump.fill('10'); await jump.press('Enter');
    await page.waitForFunction(() => document.querySelector('input[readonly]')?.value === 'batch-10');
    assert.equal(await field('Alt Text').inputValue(), 'Saved alt 10');
    assert.equal(await page.locator('input[placeholder="e.g. 2024"]').inputValue(), '2019');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
