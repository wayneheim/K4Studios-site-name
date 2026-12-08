import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fixtureDataset } from './helpers/gallery-editor-batch-fixture.mjs';
import { swapFixture } from './helpers/gallery-data-swapper-fixture.mjs';
import { createSwapperDraft } from '../src/utils/galleryDataSwapper.mjs';

const origin = 'http://127.0.0.1:4321';
const fields = ['title', 'description', 'alt', 'keywords', 'story', 'notes'];

async function setup(options = {}) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  const errors = [], requests = [];
  let reloadOnCommit = options.reloadOnCommit;
  let complete;
  const completed = new Promise(resolve => { complete = resolve; });
  const api = swapFixture({ onWrite: async () => {
    if (reloadOnCommit) {
      reloadOnCommit = false;
      await page.reload({ waitUntil: 'domcontentloaded' });
    }
  } });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.endsWith('/updateGalleryItem')) {
      let response;
      if (request.method() === 'GET') {
        response = await api.handler({ httpMethod: 'GET', queryStringParameters: { datasetPath: fixtureDataset } });
      } else {
        const body = request.postDataJSON(); requests.push(body);
        assert.equal(body.action, 'saveEditorBatch', 'Both sides must use a single batch request');
        response = options.failSave
          ? { statusCode: 409, body: JSON.stringify({ error: 'Fixture rejected the swap' }) }
          : await api.handler({ httpMethod: 'POST', body: request.postData() });
        complete(response);
      }
      try { await route.fulfill({ status: response.statusCode, contentType: 'application/json', body: response.body }); }
      catch (error) { if (!options.reloadOnCommit) throw error; }
      return;
    }
    if (url.pathname.startsWith('/.netlify/functions/')) throw new Error('Unexpected function request: ' + url.pathname);
    return route.continue();
  });
  try {
    await page.goto(`${origin}/admin/GalleryDataSwapper?dataset=${encodeURIComponent(fixtureDataset)}`);
    await page.waitForFunction(expected => document.querySelector('#gallery-select')?.value === expected, fixtureDataset);
    await page.getByText('Chapter 1', { exact: true }).click();
    await page.getByText('Chapter 2', { exact: true }).click({ modifiers: ['Control'] });
    await page.getByText('Chapter 2', { exact: true }).click({ button: 'right' });
    await page.getByText('Adjust Data', { exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Adjust image data' });
    await dialog.waitFor();
    return { browser, page, dialog, api, errors, requests, completed };
  } catch (error) { await browser.close(); throw error; }
}

async function swapAll(dialog) {
  const buttons = dialog.getByTitle('Swap this field between A and B', { exact: true });
  for (let index = 0; index < fields.length; index++) await buttons.nth(index).click();
}

test('Data Swapper exchanges all six fields and keeps both copies after save and reload', { timeout: 45000 }, async () => {
  const { browser, page, dialog, api, errors, requests } = await setup();
  try {
    await swapAll(dialog);
    assert.equal(await dialog.locator('input').first().inputValue(), 'Chapter 2');
    await dialog.getByRole('button', { name: 'Save Changes', exact: true }).click();
    await page.getByRole('heading', { name: 'Changes Saved' }).waitFor();
    assert.equal(requests.length, 1);
    await page.reload();
    await page.getByText('Chapter 2', { exact: true }).waitFor();
    const saved = await api.readRecords();
    for (const [index, originalIndex] of [[0, 1], [1, 0]]) {
      const actual = createSwapperDraft(saved[index]), expected = createSwapperDraft(api.records[originalIndex]);
      for (const field of fields) assert.deepEqual(actual[field], expected[field]);
      assert.equal(saved[index].src, api.records[index].src);
    }
    assert.deepEqual(api.writes, [api.galleryPath]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('Data Swapper keeps the draft open on failure, then clone still copies only its chosen field', { timeout: 45000 }, async () => {
  const { browser, page, dialog, api, requests } = await setup({ failSave: true });
  try {
    await dialog.getByTitle('Clone story from A to B', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Save Changes', exact: true }).click();
    await dialog.getByRole('alert').filter({ hasText: 'Fixture rejected the swap' }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Changes Saved' }).count(), 0);
    assert.deepEqual(requests[0].edits.map(edit => edit.patch), [{}, { story: 'Story 1' }]);
    assert.equal(await dialog.locator('textarea').nth(2).inputValue(), 'Story 1');
    assert.deepEqual(await api.readRecords(), api.records);
    assert.deepEqual(api.writes, []);
    assert.equal(await dialog.getByRole('button', { name: 'Save Changes', exact: true }).isEnabled(), true);
  } finally { await browser.close(); }
});

test('a dev reload during the file write cannot leave half a swap saved', { timeout: 45000 }, async () => {
  const { browser, page, dialog, api, completed, requests, errors } = await setup({ reloadOnCommit: true });
  try {
    await swapAll(dialog);
    await dialog.getByRole('button', { name: 'Save Changes', exact: true }).click();
    const response = await completed;
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(requests.length, 1);
    const saved = await api.readRecords();
    assert.equal(saved[0].title, 'Chapter 2');
    assert.equal(saved[1].title, 'Chapter 1');
    assert.equal(saved[0].story, 'Story 2');
    assert.equal(saved[1].story, 'Story 1');
    await page.getByText('Chapter 2', { exact: true }).waitFor();
    assert.deepEqual(api.writes, [api.galleryPath]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
