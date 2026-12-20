import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { chromium } from 'playwright';
import { createBatchFixture, fixtureDataset } from './helpers/gallery-editor-batch-fixture.mjs';

const origin = 'http://127.0.0.1:4321';
const key = `batch-1:${fixtureDataset}`;

for (const turboMode of [false, true]) {
  test(`${turboMode ? 'Turbo' : 'regular'} editor keeps OIM and Scout exclusive through save and reload`, { timeout: 45000 }, async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const api = createBatchFixture({ count: 1 });
      api.files.set(api.galleryPath, `export const galleryData = ${JSON.stringify([{ ...api.records[0], contentSource: 'ai' }])};`);
      let registry = JSON.stringify({ images: { [key]: { classification: 'scout' } } });
      const module = { exports: {} }, posts = [], errors = [];
      vm.runInNewContext(fs.readFileSync('netlify/functions/contentClassificationRegistry.cjs', 'utf8'), {
        module, exports: module.exports, process: { cwd: () => '/fixture' },
        require(name) {
          if (name === 'path') return path;
          if (name === '../lib/function-budget.cjs') return { withFunctionBudget: (_name, handler) => handler };
          if (name === 'fs/promises') return {
            readFile: async () => registry,
            writeFile: async (_file, text) => { registry = text; },
          };
          throw Error('Unexpected dependency: ' + name);
        },
      });
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(({ fixtureDataset, turboMode }) => {
        sessionStorage.setItem('k4-editor:resume', JSON.stringify({
          selectedPath: fixtureDataset, idx: 0, filter: '', backupMade: true,
          realBackupMade: true, turboMode, ts: Date.now(),
        }));
      }, { fixtureDataset, turboMode });
      await page.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.endsWith('/contentClassificationRegistry')) {
          // Reproduce the editor tunnel's cached pre-edit registry response.
          if (request.method() === 'GET' && !url.searchParams.has('_t')) {
            return route.fulfill({ json: { images: { [key]: { classification: 'scout' } } } });
          }
          const event = { httpMethod: request.method(), body: request.postData() };
          if (request.method() === 'POST') posts.push(request.postDataJSON());
          const response = await module.exports.handler(event);
          return route.fulfill({ status: response.statusCode, contentType: 'application/json', body: response.body });
        }
        if (url.pathname.endsWith('/updateGalleryItem')) {
          const response = await api.handler({ httpMethod: request.method(), body: request.postData() });
          return route.fulfill({ status: response.statusCode, contentType: 'application/json', body: response.body });
        }
        if (url.pathname.endsWith('/seriesRegistry')) {
          assert.equal(request.method(), 'GET');
          const series = api.readRegistry();
          return route.fulfill({ json: url.searchParams.has('imageId') ? { series: series.series['batch-1'] } : series });
        }
        if (url.pathname.startsWith('/.netlify/functions/')) {
          assert.equal(request.method(), 'GET', 'No other admin writes are expected');
          return route.fulfill({ json: { images: {} } });
        }
        if (url.pathname === fixtureDataset && url.searchParams.has('_t')) {
          return route.fulfill({ contentType: 'text/javascript', body: api.files.get(api.galleryPath) });
        }
        return route.continue();
      });
      const oim = page.getByRole('button', { name: 'OIM', exact: true }).last();
      const scout = page.getByRole('button', { name: 'Scout', exact: true }).last();
      const expectState = async (oimActive, scoutActive) => {
        await page.waitForFunction(({ oimActive, scoutActive }) => {
          const buttons = [...document.querySelectorAll('button[aria-pressed]')];
          return buttons.find(b => b.textContent.trim() === 'OIM')?.getAttribute('aria-pressed') === String(oimActive) &&
            buttons.find(b => b.textContent.trim() === 'Scout')?.getAttribute('aria-pressed') === String(scoutActive);
        }, { oimActive, scoutActive });
      };
      await page.goto(`${origin}/admin/GalleryEditor`);
      await expectState(false, true);
      const humanSave = page.waitForResponse(response => response.url().endsWith('/updateGalleryItem') && response.request().method() === 'POST');
      await oim.click();
      await expectState(true, false);
      await humanSave;
      await page.getByText('OIM saved.', { exact: true }).last().waitFor();
      assert.equal((await api.readRecords())[0].contentSource, 'human');
      assert.equal(Object.hasOwn(JSON.parse(registry).images[key], 'scout'), false);
      await page.reload(); await expectState(true, false);
      await page.getByText('Mark saved.', { exact: true }).last().waitFor();
      await scout.click(); await expectState(false, true);
      await page.reload(); await expectState(false, true);
      await scout.click(); await expectState(false, false);
      await oim.click(); await expectState(true, false);
      await oim.click(); await expectState(false, false);
      assert.equal(JSON.parse(registry).images[key], undefined);
      assert.ok(posts.every(post => post.scout !== true));
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}
