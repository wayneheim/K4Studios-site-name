import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { ARMATURE_PATH, ARMATURE_WILD_WEST_PATH } from '../src/utils/armatureEvents.mjs';

test('Armature clicks use one existing collector POST per action and preserve native links', async () => {
  const requests = [];
  const markup = `<aside data-armature-widget="standard">
    <a id="image" data-armature-link="image" href="${ARMATURE_PATH}"><span>Magazine image</span></a>
    <a id="cta" data-armature-link="cta" href="${ARMATURE_PATH}">Explore</a>
    <a id="aotw" data-armature-link="aotw" href="https://aotw.com/2026/02/painterly-photography/">Art of the West</a>
  </aside><main class="armature-page">
    <a id="hero" data-armature-placement="hero_article" href="https://www.mtoutlaw.com/the-armature-beneath-the-legends/">Read article</a>
    <a id="graphic" data-armature-placement="hero_image" href="https://www.mtoutlaw.com/the-armature-beneath-the-legends/">Graphic</a>
    <a id="issue" data-armature-placement="hero_issue" href="https://www.mtoutlaw.com/issue/winter-2027/">Issue</a>
    <a id="finale" data-armature-placement="finale_cta" href="https://www.mtoutlaw.com/the-armature-beneath-the-legends/">Closing bar</a>
    <a id="next" href="/Other/Narrative-Vacuum?query=private-search#intro">Keep going</a>
    <figure class="artwork"><a id="artwork" href="${ARMATURE_WILD_WEST_PATH}/Western-Narratives/Color/i-9BhX2Lj">Lenore</a></figure>
    <a id="hash" href="#conversation">Same page</a><a id="self" href="${ARMATURE_PATH}/">Self</a>
    <a id="email" href="mailto:test@example.com">Email</a><a id="download" download href="/file.pdf">Download</a>
  </main>`;
  const server = http.createServer(async (req, res) => {
    const cors = { 'Access-Control-Allow-Origin': req.headers.origin || '*', 'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
    if (req.url === '/__k4e') {
      let text = ''; for await (const chunk of req) text += chunk;
      requests.push({ method: req.method, contentType: req.headers['content-type'], body: text ? JSON.parse(text) : null });
      res.writeHead(204, cors); res.end(); return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(markup);
  });
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const bundled = await build({ stdin: {
    contents: "import {initArmatureTracking} from './src/utils/armatureTracking';initArmatureTracking();initArmatureTracking();",
    resolveDir: process.cwd(),
  }, tsconfigRaw: {}, bundle: true, write: false, platform: 'browser', format: 'iife' });
  const code = bundled.outputFiles[0].text.replaceAll('https://edge.k4studios.com', `http://localhost:${port}`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const browserErrors = [];
    page.on('pageerror', error => browserErrors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') browserErrors.push(message.text()); });
    await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
    const reviewOrigin = `http://127.0.0.2:${port}`;
    const open = async path => {
      await page.goto(reviewOrigin + path);
      await page.addScriptTag({ content: code });
      await page.evaluate(() => {
        document.addEventListener('click', event => event.preventDefault());
        document.addEventListener('auxclick', event => event.preventDefault());
      });
    };
    await open('/');
    await page.locator('#image span').click(); await page.locator('#cta').click(); await page.locator('#aotw').click();
    await open(ARMATURE_WILD_WEST_PATH);
    await page.locator('#image').click({ modifiers: ['Control'] });
    await page.locator('#cta').click({ button: 'middle' });
    await open(ARMATURE_PATH);
    for (const id of ['hero', 'graphic', 'issue', 'finale', 'next', 'artwork', 'hash', 'self', 'email', 'download']) await page.locator('#' + id).click();
    const armatureRequests = () => requests.filter(req => req.body?.event?.startsWith('armature_'));
    for (let attempt = 0; attempt < 100 && armatureRequests().length < 11; attempt++) await new Promise(resolve => setTimeout(resolve, 20));
    const sent = armatureRequests();
    assert.equal(sent.length, 11, JSON.stringify({ events: requests.map(req => req.body?.event || req.method), browserErrors }));
    assert.ok(sent.every(req => req.method === 'POST' && req.contentType.startsWith('text/plain')), 'Simple Armature POSTs, no duplicate pixel');
    assert.deepEqual(sent.map(req => req.body.event), [
      'armature_widget_click', 'armature_widget_click', 'armature_widget_press_click',
      'armature_widget_click', 'armature_widget_click',
      'armature_magazine_click', 'armature_magazine_click', 'armature_magazine_click', 'armature_magazine_click',
      'armature_internal_click', 'armature_internal_click',
    ]);
    assert.deepEqual(sent.slice(0, 5).map(req => req.body.source_layer), [
      'armature_widget_home_image_v1', 'armature_widget_home_cta_v1', 'armature_widget_home_aotw_v1',
      'armature_widget_wild_west_image_v1', 'armature_widget_wild_west_cta_v1',
    ]);
    assert.equal(sent.at(-2).body.gallery_id, '/Other/Narrative-Vacuum');
    assert.equal(sent.at(-1).body.gallery_id, ARMATURE_WILD_WEST_PATH + '/Western-Narratives/Color/i-9BhX2Lj');
    assert.equal(sent.at(-1).body.source_layer, 'armature_page_artwork_v1');
    assert.ok(!JSON.stringify(sent).includes('private-search'));
    assert.ok(sent.every(req => req.body.image_id === null));
    assert.equal(await page.locator('#hero').getAttribute('href'), 'https://www.mtoutlaw.com/the-armature-beneath-the-legends/');
    await page.goto(`http://localhost:${port}/`);
    await page.addScriptTag({ content: code });
    await page.evaluate(() => document.addEventListener('click', event => event.preventDefault()));
    await page.locator('#cta').click(); await page.waitForTimeout(150);
    assert.equal(armatureRequests().length, 11, 'Localhost reviews must not write production analytics');
  } finally {
    await browser.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  }
});
