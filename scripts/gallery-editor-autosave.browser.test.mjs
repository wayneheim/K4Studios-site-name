// All API traffic is mocked. These tests never write gallery files or backups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const dataset = '/src/data/Other/Photo-Shoots/South-Dakota/Fiddlers-Green-26-Expedition.mjs';
const size = '11" x 17"';
async function setup(browser, { indexDelay = 0 } = {}) {
  const page = await browser.newPage();
  const writes = [];
  const errors = [];
  let failAction = '';
  const records = [1, 2, 3].map(n => ({ id: `nav-${n}`, title: `Chapter ${n}`, alt: 'Saved alt', sortOrder: n, src: 'http://127.0.0.1:4321/test-nav-image.svg' }));
  const series = Object.fromEntries(records.map(item => [item.id, { tiers: ['sketch', 'foundation', 'chronicle'], excludeSizes: {}, yearCreated: '2024', editionData: {} }]));
  const cachedRegistry = { images: Object.fromEntries(records.map(item => [`${item.id}:${dataset}`, item.id])), series: structuredClone(series) };
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== 'http://127.0.0.1:4321') return route.abort();
    if (url.pathname.startsWith('/.netlify/functions/')) {
      const endpoint = url.pathname.split('/').pop();
      if (request.method() === 'POST') {
        const body = request.postDataJSON();
        writes.push({ endpoint, ...body });
        if (body.action === failAction || endpoint === failAction) return route.fulfill({ status: 500, json: { error: 'Test save failure' } });
        if (body.action === 'saveEditorBatch') {
          const requests = body.edits.flatMap(edit => edit.registryRequests || []);
          if (requests.some(request => request.action === failAction)) return route.fulfill({ status: 500, json: { error: 'Test save failure' } });
          for (const edit of body.edits) Object.assign(records.find(item => item.id === edit.id), edit.patch);
          for (const request of requests) {
            writes.push({ endpoint: 'seriesRegistry', ...request });
            if (request.action === 'register') Object.assign(series[request.imageId], request);
            if (request.action === 'setEditionData') series[request.imageId].editionData[request.data.tier] = { ...series[request.imageId].editionData[request.data.tier], ...request.data };
            if (request.action === 'setArtistProof') {
              const tier = series[request.imageId].editionData[request.data.tier] ||= {};
              (tier.artistProofsBySize ||= {})[request.data.size] = request.data.proof;
            }
          }
          return route.fulfill({ json: { ok: true, verified: true, savedIds: body.edits.map(edit => edit.id) } });
        }
        if (endpoint === 'visualIndex' && indexDelay) await new Promise(resolve => setTimeout(resolve, indexDelay));
        if (endpoint === 'updateGalleryItem') Object.assign(records.find(item => item.id === body.id), body.patch);
        if (body.action === 'register') Object.assign(series[body.imageId], Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined)));
        if (body.action === 'setEditionData') series[body.imageId].editionData[body.data.tier] = { ...series[body.imageId].editionData[body.data.tier], ...body.data };
        if (body.action === 'setArtistProof') {
          const tier = series[body.imageId].editionData[body.data.tier] ||= {};
          (tier.artistProofsBySize ||= {})[body.data.size] = body.data.proof;
        }
        return route.fulfill({ json: { ok: true } });
      }
      if (endpoint === 'seriesRegistry') {
        const imageId = url.searchParams.get('imageId');
        if (!imageId && !url.searchParams.has('_t')) return route.fulfill({ json: cachedRegistry });
        return route.fulfill({ json: imageId ? { series: series[imageId] } : { images: Object.fromEntries(records.map(item => [`${item.id}:${dataset}`, item.id])), series } });
      }
      return route.fulfill({ json: { images: {} } });
    }
    if (url.pathname === '/test-nav-image.svg') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" />' });
    if (url.pathname === dataset && url.searchParams.has('_t')) return route.fulfill({ contentType: 'text/javascript', body: `export const galleryData=${JSON.stringify(records)};` });
    return route.continue();
  });
  await page.goto(`http://127.0.0.1:4321/admin/GalleryEditor?file=${encodeURIComponent(dataset)}`);
  await page.waitForFunction(() => document.querySelector('input[readonly]')?.value === 'nav-1');
  await page.waitForFunction(() => document.querySelector('input[placeholder="e.g. 2024"]')?.value === '2024');
  await page.getByRole('button', { name: 'Make Data Backup' }).click();
  await page.getByText('Editing unlocked', { exact: false }).waitFor();
  return { page, writes, errors, fail: action => { failAction = action; }, year: page.locator('input[placeholder="e.g. 2024"]'), auto: page.getByLabel('Auto-save on nav'), next: page.getByRole('button', { name: 'Next', exact: true }) };
}
const waitForImage = (page, id) => page.waitForFunction(expected => document.querySelector('input[readonly]')?.value === expected, id);

test('navigation saves pending Series & Status and AP edits, with failure protection', { timeout: 120000 }, async t => {
  const browser = await chromium.launch({ headless: true });
  try {
    await t.test('Save Series Data acknowledges tiers and sizes without leaving a pending image', async () => {
      const { page, errors } = await setup(browser);
      try {
        await page.getByText('Foundation', { exact: true }).click();
        await page.getByRole('button', { name: '20" x 24"', exact: true }).click();
        await page.getByRole('button', { name: 'Save All Changes (1)', exact: true }).waitFor();
        await page.getByRole('button', { name: /Save Series Data/ }).click();
        await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor({ timeout: 3000 });
        assert.equal(await page.getByText('Unsaved changes', { exact: true }).count(), 0);
        await page.reload();
        await waitForImage(page, 'nav-1');
        assert.equal(await page.getByRole('checkbox', { name: 'Foundation', exact: true }).isChecked(), false);
        await page.getByTitle('20" x 24" is excluded — click to enable', { exact: true }).waitFor();
        await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor();
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
    await t.test('series save retains pending copy, and single image save preserves Title and Story verbatim', async () => {
      const { page, errors } = await setup(browser);
      try {
        const title = 'A "quoted" title — Wayne’s copy';
        const story = 'First line.\n\nA second line with \\ and `literal` characters.';
        const titleField = page.locator('label').filter({ hasText: /^Title$/ }).locator('..').locator('input');
        const storyField = page.locator('label').filter({ hasText: /^The Story/ }).locator('..').locator('textarea');
        await titleField.fill(title);
        await storyField.fill(story);
        await page.getByText('Foundation', { exact: true }).click();
        await page.getByRole('button', { name: /Save Series Data/ }).click();
        await page.getByText('Series data saved for nav-1.', { exact: true }).waitFor();
        await page.getByRole('button', { name: 'Save All Changes (1)', exact: true }).waitFor();
        await page.getByRole('button', { name: 'Save This Image', exact: true }).click();
        await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor();
        await page.reload();
        await waitForImage(page, 'nav-1');
        assert.equal(await titleField.inputValue(), title);
        assert.equal(await storyField.inputValue(), story);
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
    await t.test('queued pricing stays with each image through navigation and reload, then Save All saves both', async () => {
      const { page, writes, errors, year, auto, next } = await setup(browser);
      try {
        await auto.uncheck();
        const before = writes.length;
        await year.fill('2020');
        await page.getByTitle(`Printed count for ${size}`, { exact: true }).fill('2');
        await page.getByTitle(`Sold count for ${size}`, { exact: true }).fill('1');
        await page.getByRole('spinbutton', { name: `AP price for ${size}`, exact: true }).fill('250');
        await next.click();
        await waitForImage(page, 'nav-2');
        await year.fill('2021');
        await page.getByRole('button', { name: '20" x 24"', exact: true }).click();
        await page.getByRole('button', { name: 'Prev', exact: true }).click();
        await waitForImage(page, 'nav-1');
        assert.equal(await year.inputValue(), '2020');
        assert.equal(await page.getByTitle(`Printed count for ${size}`, { exact: true }).inputValue(), '2');
        assert.equal(await page.getByRole('spinbutton', { name: `AP price for ${size}`, exact: true }).inputValue(), '250');
        assert.equal(writes.length, before, 'Queuing performs no API writes');
        await page.reload();
        await waitForImage(page, 'nav-1');
        assert.equal(await year.inputValue(), '2020');
        assert.equal(await page.getByRole('spinbutton', { name: `AP price for ${size}`, exact: true }).inputValue(), '250');
        await page.getByRole('button', { name: 'Save All Changes (2)', exact: true }).click();
        await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor();
        const registered = writes.filter(write => write.action === 'register');
        assert.equal(registered.find(write => write.imageId === 'nav-1').yearCreated, '2020');
        assert.equal(registered.find(write => write.imageId === 'nav-2').yearCreated, '2021');
        assert.deepEqual(registered.find(write => write.imageId === 'nav-2').excludeSizes.chronicle, ['20" x 24"']);
        assert.equal(writes.find(write => write.action === 'setArtistProof').data.proof.price, 250);
        assert.equal(writes.find(write => write.action === 'setEditionData').data.soldBySize[size], 1);
        assert.equal(writes.filter(write => write.endpoint === 'updateGalleryItem' && write.action !== 'saveEditorBatch').length, 0);
        await page.reload();
        await waitForImage(page, 'nav-1');
        await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor();
        assert.equal(await year.inputValue(), '2020');
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
    await t.test('failed Save All retains queued pricing for a retry', async () => {
      const { page, year, auto, fail } = await setup(browser);
      try {
        await auto.uncheck();
        await year.fill('2022');
        fail('register');
        await page.getByRole('button', { name: 'Save All Changes (1)', exact: true }).click();
        await page.getByText('Queue retained:', { exact: false }).waitFor();
        await page.getByRole('button', { name: 'Save All Changes (1)', exact: true }).waitFor();
        assert.equal(await year.inputValue(), '2022');
        fail('');
        await page.getByRole('button', { name: 'Save All Changes (1)', exact: true }).click();
        await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor();
      } finally { await page.close(); }
    });
    await t.test('Save This Image and Save All clear dirty count before slow indexing, including after reload', async () => {
      const { page, errors, auto, next } = await setup(browser, { indexDelay: 3000 });
      try {
        await auto.check();
        const alt = page.locator('label').filter({ hasText: /^Alt Text$/ }).locator('..').locator('input');
        await alt.fill('Saved once');
        await page.getByRole('button', { name: 'Save This Image', exact: true }).click();
        await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor({ timeout: 1200 });
        await page.reload();
        await waitForImage(page, 'nav-1');
        await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor();
        assert.equal(await alt.inputValue(), 'Saved once');
        await alt.fill('Saved again');
        await page.getByRole('button', { name: 'Save All Changes (1)', exact: true }).click();
        await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor({ timeout: 1200 });
        await next.click();
        await waitForImage(page, 'nav-2');
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
    await t.test('metadata-only Next does not depend on an unrelated registry write', async () => {
      const { page, writes, errors, auto, next, fail } = await setup(browser);
      try {
        await auto.check();
        fail('register');
        await page.locator('label').filter({ hasText: /^Alt Text$/ }).locator('..').locator('input').fill('Metadata only');
        await next.click();
        await waitForImage(page, 'nav-2');
        await page.getByRole('button', { name: 'Save All Changes (0)', exact: true }).waitFor();
        assert.equal(writes.filter(write => write.action === 'register').length, 0);
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
    await t.test('Next saves year, sizes, tiers, counts, AP and metadata; clean Prev makes no writes', async () => {
      const { page, writes, errors, year, auto, next } = await setup(browser);
      try {
        await auto.check();
        await year.fill('2025');
        await page.getByText('Foundation', { exact: true }).click();
        await page.getByRole('button', { name: '20" x 24"', exact: true }).click();
        await page.getByTitle(`Printed count for ${size}`, { exact: true }).fill('2');
        await page.getByTitle(`Sold count for ${size}`, { exact: true }).fill('1');
        await page.getByRole('spinbutton', { name: `AP price for ${size}`, exact: true }).fill('250');
        await page.getByRole('spinbutton', { name: 'AP price for 16" x 20"', exact: true }).fill('300');
        const alt = page.locator('label').filter({ hasText: /^Alt Text$/ }).locator('..').locator('input');
        await alt.fill('Updated alt');
        await next.click();
        await waitForImage(page, 'nav-2');
        const registered = writes.filter(write => write.action === 'register');
        assert.equal(registered.length, 1);
        assert.equal(registered[0].yearCreated, '2025');
        assert.deepEqual(registered[0].tiers, ['sketch', 'chronicle']);
        assert.deepEqual(registered[0].excludeSizes.chronicle, ['20" x 24"']);
        const counts = writes.find(write => write.action === 'setEditionData');
        assert.equal(counts.data.printedBySize[size], 2);
        assert.equal(counts.data.soldBySize[size], 1);
        assert.deepEqual(writes.filter(write => write.action === 'setArtistProof').map(write => write.data.proof.price), [250, 300]);
        assert.equal(writes.find(write => write.endpoint === 'updateGalleryItem').patch.alt, 'Updated alt');
        const before = writes.length;
        await page.getByRole('button', { name: 'Prev', exact: true }).click();
        await waitForImage(page, 'nav-1');
        assert.equal(writes.length, before);
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
    await t.test('failed registry or metadata saves keep the current record and pending inputs', async () => {
      const { page, writes, errors, year, auto, next, fail } = await setup(browser);
      try {
        await auto.check();
        await year.fill('2026');
        fail('register');
        await next.click();
        await page.getByText('Pricing changes remain queued:', { exact: false }).waitFor();
        assert.equal(await page.locator('input[readonly]').inputValue(), 'nav-1');
        assert.equal(await year.inputValue(), '2026');
        fail('');
        await next.click();
        await waitForImage(page, 'nav-2');
        assert.equal(writes.filter(write => write.action === 'register').at(-1).yearCreated, '2026');
        const alt = page.locator('label').filter({ hasText: /^Alt Text$/ }).locator('..').locator('input');
        await alt.fill('Keep this unsaved alt');
        fail('updateGalleryItem');
        await next.click();
        await page.getByText('Auto-save failed.', { exact: false }).waitFor();
        assert.equal(await page.locator('input[readonly]').inputValue(), 'nav-2');
        assert.equal(await alt.inputValue(), 'Keep this unsaved alt');
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
    await t.test('Jump saves status and year; turning auto-save off performs no writes', async () => {
      const { page, writes, errors, year, auto, next } = await setup(browser);
      try {
        await auto.check();
        await year.fill('2026');
        await page.locator('#gallery-editor-pro select').last().selectOption('removed');
        const jump = page.locator('input[placeholder="#"]');
        await jump.fill('3');
        await jump.press('Enter');
        await waitForImage(page, 'nav-3');
        assert.equal(writes.find(write => write.action === 'register').yearCreated, '2026');
        assert.equal(writes.find(write => write.endpoint === 'updateGalleryItem').patch.status, 'removed');
        await auto.uncheck();
        await year.fill('2027');
        const before = writes.length;
        await page.getByRole('button', { name: 'Prev', exact: true }).click();
        await waitForImage(page, 'nav-2');
        assert.equal(writes.length, before);
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
  } finally { await browser.close(); }
});
