// Read-only public photograph checks. No production publication or hosted APIs.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { getProofCases, root, output } from './models.mjs';
process.env.K4_PROOF_PORT = '0';
const {server} = await import('./preview.mjs');
if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const cases = await getProofCases();
const foundation = cases.find(x => x.lane === 'foundation');
const wood = cases.find(x => x.lane === 'engrained');
const expedition = cases.find(x => x.lane === 'expedition');
const records = [
  {lane: 'named artwork', image: foundation.image, route: foundation.route + '?print=' + foundation.group.offers[0].productKey},
  {lane: 'Linked Engrained family artwork', image: wood.image, route: wood.route + '?print=' + wood.group.offers.at(-1).productKey},
  {lane: 'Expedition storefront only', image: expedition.image, route: expedition.galleryPath},
];
const directory = process.env.K4_PHOTO_DIRECTORY ? path.resolve(process.env.K4_PHOTO_DIRECTORY) : path.join(output, 'photos');
fs.mkdirSync(directory, {recursive: true});
const report = {checkedAt: new Date().toISOString(), hostedFunctionInvocations: 0,
  method: 'Download existing public SmugMug derivatives; load those exact photograph bytes in the local browser. Expedition photographs also load directly from their real public SmugMug URLs. Other images use placeholders. This does not validate unpublished Cloudflare image-proxy changes.',
  checks: [], passed: false};
let browser;
try {
  browser = await chromium.launch({headless: true});
  for (const record of records) {
    const source = record.image.srcM || record.image.src;
    assert.equal(new URL(source).hostname, 'photos.smugmug.com');
    const response = await fetch(source, {signal: AbortSignal.timeout(30000)});
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type').startsWith('image/'));
    const bytes = Buffer.from(await response.arrayBuffer());
    const file = path.join(directory, record.image.id + '.jpg'); fs.writeFileSync(file, bytes);
    const context = await browser.newContext({viewport: {width: 1440, height: 1100}});
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.resourceType() === 'image') {
        if (record === records.at(-1) && url.hostname === 'photos.smugmug.com' && url.pathname.includes(record.image.id)) return route.continue();
        if (url.pathname.includes(record.image.id)) return route.fulfill({contentType: response.headers.get('content-type'), body: bytes});
        return route.fulfill({contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'});
      }
      if (url.pathname.startsWith('/.netlify/functions/')) return route.fulfill({status: 404, body: ''});
      if (url.origin === origin) return route.continue();
      return route.fulfill({status: 204, body: ''});
    });
    const page = await context.newPage();
    await page.goto(origin + record.route, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => !document.querySelector('astro-island[client="load"][ssr]'), {timeout: 20000});
    // Let the existing chapter entrance animation finish before recording a
    // visible photograph; SSR images can be replaced during hydration.
    await page.waitForTimeout(1500);
    await page.waitForFunction(id => [...document.images].some(img => img.currentSrc.includes(id)
      && img.naturalWidth > 100 && img.naturalHeight > 100 && img.getBoundingClientRect().width > 100), record.image.id, {timeout: 20000}).catch(async error => {
        console.error(JSON.stringify(await page.evaluate(() => [...document.images].map(img => ({src: img.currentSrc, width: img.naturalWidth, visibleWidth: img.getBoundingClientRect().width})))));
        await page.screenshot({path: path.join(directory, record.image.id + '-failure.png')});
        throw error;
      });
    const dimensions = await page.evaluate(id => [...document.images].filter(img => img.currentSrc.includes(id)
      && img.naturalWidth > 100).map(img => ({width: img.naturalWidth, height: img.naturalHeight})), record.image.id);
    assert.ok(dimensions.length, 'The hydrated page retains a real decoded photograph.');
    if (record === records.at(-1)) {
      assert.ok(await page.evaluate(id => [...document.images].some(img => img.currentSrc.includes(id)
        && new URL(img.currentSrc).hostname === 'photos.smugmug.com' && img.naturalWidth > 100), record.image.id),
      'Expedition photograph must load through its unchanged real public delivery URL.');
    }
    await page.evaluate(id => {
      [...document.images].find(img => img.currentSrc.includes(id) && img.naturalWidth > 100)
        ?.scrollIntoView({block: 'center', behavior: 'instant'});
    }, record.image.id);
    await page.waitForTimeout(350);
    const screenshot = path.join(directory, record.image.id + '.png'); await page.screenshot({path: screenshot});
    report.checks.push({lane: record.lane, imageId: record.image.id, source, sourceStatus: response.status,
      downloadedBytes: bytes.length, dimensions, screenshot, merchantIncluded: record === records.at(-1) ? false : undefined});
    console.log('PASS real photograph: ' + record.lane + ' ' + record.image.id);
    await context.close();
  }
  report.passed = true;
} catch (error) {report.failure = String(error.stack || error); process.exitCode = 1; console.error(report.failure);}
finally {
  fs.writeFileSync(path.join(root, process.env.K4_PHOTO_REPORT || 'docs/shared-product-group-proof-photos-2026-12-07.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
}
