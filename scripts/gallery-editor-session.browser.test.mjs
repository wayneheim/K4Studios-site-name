// Uses the existing Astro dev server. Every API write and gallery import is
// intercepted: this test cannot edit Wayne's galleries or create real backups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

test('EditorPro retains dataset backup, chapter, main form and raw Turbo across reloads', { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const paths = [
      '/src/data/Other/Photo-Shoots/South-Dakota/Fiddlers-Green-26-Expedition.mjs',
      '/src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Native-Americans/NA-Black-White.mjs',
    ];
    const records = Array.from({ length: 12 }, (_, i) => ({ id: `test-image-${i + 1}`, title: `Chapter ${i + 1}`, alt: `Saved alt ${i + 1}`, keywords: ['saved'], sortOrder: i + 1, contentSource: 'human' }));
    let backups = 0;
    const writes = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== 'http://127.0.0.1:4321') return route.abort();
      if (url.pathname.startsWith('/.netlify/functions/')) {
        const name = url.pathname.split('/').pop();
        if (request.method() === 'POST') {
          writes.push({ name, body: request.postDataJSON() });
          if (name === 'saveGalleryBackup') backups++;
        }
        return route.fulfill({ json: name === 'seriesRegistry' || name === 'contentClassificationRegistry' ? { images: {}, series: {} } : { ok: true } });
      }
      if (paths.includes(url.pathname) && url.searchParams.has('_t')) {
        return route.fulfill({ contentType: 'text/javascript', body: `export const galleryData = ${JSON.stringify(records)};` });
      }
      return route.continue();
    });
    const formField = label => page.locator('label').filter({ hasText: new RegExp(`^${label}$`) }).locator('..').locator('input, textarea').first();
    await page.goto(`http://127.0.0.1:4321/admin/GalleryEditor?file=${encodeURIComponent(paths[0])}`);
    await page.waitForFunction(() => document.querySelector('input[readonly]')?.value === 'test-image-1');
    await page.getByRole('button', { name: 'Make Data Backup' }).click();
    await page.getByText('Editing unlocked', { exact: false }).waitFor();
    const jump = page.locator('input[placeholder="#"]');
    await jump.fill('11');
    await jump.press('Enter');
    await formField('Alt Text').fill('Chapter eleven pending alt');
    await formField('Keywords \\(comma separated\\)').fill('pending, eleven');
    for (let reload = 0; reload < 7; reload++) {
      await page.reload();
      await page.getByText('Editing unlocked', { exact: false }).waitFor();
      await page.waitForFunction(() => document.querySelector('input[readonly]')?.value === 'test-image-11');
      assert.equal(await formField('Alt Text').inputValue(), 'Chapter eleven pending alt');
      assert.equal(await formField('Keywords \\(comma separated\\)').inputValue(), 'pending, eleven');
    }
    await page.getByRole('button', { name: /Turbo Mode/ }).click();
    const turbo = page.getByPlaceholder('Paste AI-generated content here in the <<TAG>> format...');
    const baseline = await turbo.inputValue();
    const draft = baseline.replace('Chapter eleven pending alt', 'Unpopulated Turbo alt eleven').replace('pending, eleven', 'turbo, eleven');
    await turbo.fill(draft);
    await page.reload();
    await turbo.waitFor();
    assert.equal(await turbo.inputValue(), draft);
    assert.equal(backups, 1);
    const datasets = page.locator('select').first();
    await datasets.selectOption(paths[1]);
    await page.waitForFunction(() => document.querySelector('input[readonly]')?.value === 'test-image-1');
    await page.getByRole('button', { name: 'Make Data Backup' }).waitFor();
    await page.getByRole('button', { name: 'Make Data Backup' }).click();
    await page.getByText('Editing unlocked', { exact: false }).waitFor();
    await datasets.selectOption(paths[0]);
    await turbo.waitFor();
    assert.equal(await turbo.inputValue(), draft);
    assert.equal(backups, 2);
    assert.equal(writes.filter(write => write.name === 'updateGalleryItem').length, 0);
    // Submit the restored raw block, verifying its restored baseline produces
    // the correct real save payload instead of silently dropping its changes.
    await page.getByRole('button', { name: /Populate/ }).click();
    await page.waitForFunction(() => !document.querySelector('button[title="Save just this image to the dataset on the server"]')?.disabled);
    const saved = writes.find(write => write.name === 'updateGalleryItem');
    assert.equal(saved.body.id, 'test-image-11');
    assert.equal(saved.body.patch.alt, 'Unpopulated Turbo alt eleven');
    assert.deepEqual(saved.body.patch.keywords, ['turbo', 'eleven']);
    assert.deepEqual(errors, []);
    console.log('Verified: repeated reloads, chapter 11, pending Alt/Keywords, raw Turbo, and dataset-scoped backup isolation.');
  } finally {
    await browser.close();
  }
});
