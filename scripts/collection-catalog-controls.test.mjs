import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {fileURLToPath} from 'node:url';

const script = await build({entryPoints: [fileURLToPath(new URL('../src/utils/collectionCatalogControls.js', import.meta.url))],
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), tsconfigRaw: {}, bundle: true, write: false,
  format: 'iife', globalName: 'CatalogControls', platform: 'browser'});
const base = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color';
const rows = [
  {id: 'i-one', series: 'sketch foundation chronicle legend', group: 'limited', oim: true, theme: 'a', orientation: 'horizontal', pick: 0, title: 'Shared Story'},
  {id: 'i-two', series: 'sketch foundation', group: 'open', oim: true, theme: 'a', orientation: 'vertical', title: 'Other Story'},
  {id: 'i-three', series: 'chronicle', group: 'limited', oim: false, theme: 'a', orientation: 'horizontal', pick: 1, title: 'Unmarked Story'},
  {id: 'i-four', series: 'foundation', group: 'open', oim: true, theme: 'b', orientation: 'horizontal', pick: 2, title: 'Outside Story'},
  {id: 'i-five', series: 'legend', group: 'limited', oim: false, theme: 'empty', orientation: 'horizontal', title: 'No Signature'},
];
const markup = (withOim = true) => `<div data-collection-search>
  <button data-series-sort="catalog">ALL</button><button data-series-sort="sketch"></button><button data-series-sort="foundation"></button><button data-series-sort="chronicle"></button><button data-series-sort="legend"></button>
  <button data-theme-filter="a" data-theme-aliases='["legacy-a"]' aria-pressed="false">A <span class="catalog-theme-count">3</span></button><button data-theme-filter="b" aria-pressed="false">B <span class="catalog-theme-count">1</span></button><button data-theme-filter="empty" aria-pressed="false">Empty <span class="catalog-theme-count">1</span></button>
  <button data-wayne-picks-filter aria-pressed="false"><span class="catalog-theme-name">Wayne's Favorites</span> <span class="catalog-theme-count">3</span></button>
  <button data-orientation-filter="horizontal" aria-pressed="true">Horizontal</button><button data-orientation-filter="vertical" aria-pressed="true">Vertical</button>
  ${withOim ? '<button data-oim-filter aria-pressed="false">OIM-1 only <span data-oim-count>3</span></button>' : ''}
  <button data-theme-clear disabled>Clear all</button><p data-catalog-count>5 works</p>
  <form data-title-search-form><input name="q"><button>Search</button><button type="button" data-title-search-clear hidden>Clear search</button></form>
  <div id="collection-grid"><div class="edition-group-heading--limited">Limited editions</div><div class="edition-group-heading--open">Open editions</div>${rows.map(row => `<div class="ssr-card" id="${row.id}" data-original-index="${rows.indexOf(row)}" data-title="${row.title}"
    data-theme-orders='{"${row.theme}":0}' data-oim-marked="${withOim && row.oim}" data-orientation="${row.orientation}"
    data-series="${row.series}" data-edition-group="${row.group}" ${row.pick == null ? '' : `data-wayne-pick-order="${row.pick}"`}>
    <a data-collection-image-link data-gallery-id="${base}" href="${base}/${row.id}"></a></div>`).join('')}</div>
  </div>`;

async function fixture(withOim = true, query = '') {
  const browser = await chromium.launch({headless: true});
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({status: 200, contentType: 'text/html', body: markup(withOim)}));
  const init = async () => page.addScriptTag({content: 'window.__filterEvents=[];window.k4track=(event,context)=>window.__filterEvents.push(structuredClone({event,context}));\n'+script.outputFiles[0].text + '\nCatalogControls.initEditionCatalog(document);'});
  await page.goto('http://localhost' + base + '/all' + query);
  await init();
  return {browser, page, init};
}
const ids = page => page.locator('#collection-grid > .ssr-card').evaluateAll(cards => cards.map(card => card.id));
const pressed = (page, selector) => page.locator(selector).getAttribute('aria-pressed');

test('OIM stacks with themes, Favorites, orientation and title search without clearing them', async () => {
  const {browser, page} = await fixture();
  try {
    await page.locator('[data-oim-filter]').click();
    assert.deepEqual(await ids(page), ['i-one', 'i-two', 'i-four']);
    await page.locator('[data-theme-filter="a"]').click();
    assert.deepEqual(await ids(page), ['i-one', 'i-two']);
    assert.equal(await page.locator('[data-oim-count]').textContent(), '2');
    await page.locator('[data-orientation-filter="vertical"]').click();
    assert.deepEqual(await ids(page), ['i-one']);
    await page.locator('[data-wayne-picks-filter]').click();
    assert.deepEqual(await ids(page), ['i-one', 'i-four']);
    await page.locator('input[name="q"]').fill('Shared');
    await page.locator('[data-title-search-form]').evaluate(form => form.requestSubmit());
    assert.deepEqual(await ids(page), ['i-one']);
    assert.equal(await pressed(page, '[data-wayne-picks-filter]'), 'true');
    await page.locator('[data-oim-filter]').click();
    assert.equal(await pressed(page, '[data-wayne-picks-filter]'), 'true');
    assert.equal(await page.locator('input[name="q"]').inputValue(), 'Shared');
    assert.equal(await page.locator('[data-oim-count]').textContent(), '1');
    await page.locator('[data-oim-filter]').click();
    await page.locator('[data-title-search-clear]').click();
    assert.equal(await pressed(page, '[data-oim-filter]'), 'true');
    await page.locator('[data-series-sort="chronicle"]').click();
    assert.equal(await pressed(page, '[data-oim-filter]'), 'true');
    await page.locator('[data-theme-clear]').click();
    assert.equal(await pressed(page, '[data-oim-filter]'), 'false');
    assert.equal(await pressed(page, '[data-wayne-picks-filter]'), 'false');
    assert.equal((await ids(page)).length, 5);
    assert.equal(new URL(page.url()).searchParams.has('oim'), false);
  } finally {await browser.close();}
});

test('a theme with no marked pieces stays empty, shows a live zero, and can be cleared', async () => {
  const {browser, page} = await fixture();
  try {
    await page.locator('[data-theme-filter="empty"]').click();
    assert.equal(await page.locator('[data-oim-count]').textContent(), '0');
    assert.equal(await page.locator('[data-oim-filter]').isVisible(), true);
    await page.locator('[data-oim-filter]').click();
    assert.deepEqual(await ids(page), []);
    assert.equal(await page.locator('.catalog-search-empty').count(), 1);
    assert.equal(await page.locator('[data-theme-clear]').isDisabled(), false);
    await page.locator('[data-oim-filter]').click();
    assert.deepEqual(await ids(page), ['i-five']);
    assert.equal(await pressed(page, '[data-theme-filter="empty"]'), 'true');
  } finally {await browser.close();}
});

test('OIM selection restores from its URL and stored chapter/return context', async () => {
  const {browser, page, init} = await fixture(true, '?oim=1&theme=a&q=Shared');
  try {
    assert.deepEqual(await ids(page), ['i-one']);
    const token = new URL(page.url()).searchParams.get('browse');
    const saved = await page.evaluate(token => JSON.parse(sessionStorage.getItem('k4:collection-browse:v1'))[token], token);
    assert.equal(saved.selection.oim, true);
    await page.reload();await init();
    assert.equal(await pressed(page, '[data-oim-filter]'), 'true');
    assert.equal(await page.locator('input[name="q"]').inputValue(), 'Shared');
    assert.deepEqual(await ids(page), ['i-one']);
  } finally {await browser.close();}
});

test('galleries without an OIM toggle keep ordinary filtering behavior', async () => {
  const {browser, page} = await fixture(false, '?oim=1');
  try {
    assert.equal(await page.locator('[data-oim-filter]').count(), 0);
    await page.locator('[data-theme-filter="a"]').click();
    assert.deepEqual(await ids(page), ['i-one', 'i-three', 'i-two']);
  } finally {await browser.close();}
});

test('each gallery resolves its own registered theme aliases to the current button', async () => {
  const {browser, page} = await fixture(false, '?theme=legacy-a');
  try {
    assert.equal(await pressed(page, '[data-theme-filter="a"]'), 'true');
    assert.deepEqual(await ids(page), ['i-one', 'i-three', 'i-two']);
    assert.equal(new URL(page.url()).searchParams.get('theme'), 'a');
  } finally {await browser.close();}
});

test('series selections exclude other works and empty edition sections; ALL restores only the series restriction', async () => {
  const {browser, page} = await fixture();
  try {
    await page.locator('[data-series-sort="foundation"]').click();
    assert.deepEqual(await ids(page), ['i-two', 'i-four']);
    assert.equal(await page.locator('.edition-group-heading--limited').count(), 0);
    assert.equal(await page.locator('.edition-group-heading--open').count(), 1);
    assert.equal(await page.locator('[data-oim-count]').textContent(), '2');
    await page.locator('[data-theme-filter="a"]').click();
    assert.deepEqual(await ids(page), ['i-two']);
    assert.equal(await pressed(page, '[data-series-sort="foundation"]'), 'true');
    await page.locator('[data-series-sort="chronicle"]').click();
    assert.deepEqual(await ids(page), ['i-one', 'i-three']);
    assert.equal(await page.locator('.edition-group-heading--open').count(), 0);
    await page.locator('[data-series-sort="catalog"]').click();
    assert.deepEqual(await ids(page), ['i-one', 'i-three', 'i-two']);
    assert.equal(await pressed(page, '[data-theme-filter="a"]'), 'true');
    await page.locator('[data-series-sort="legend"]').click();
    await page.locator('[data-theme-filter="empty"]').click();
    await page.locator('[data-oim-filter]').click();
    assert.deepEqual(await ids(page), []);
    assert.equal(await page.locator('.edition-group-heading--limited, .edition-group-heading--open').count(), 0);
    assert.equal(await page.locator('[data-oim-count]').textContent(), '0');
    assert.equal(await page.locator('[data-theme-clear]').isDisabled(), false);
  } finally {await browser.close();}
});

test('series stacks with Favorites, OIM, orientation and search, including after reload', async () => {
  const {browser, page, init} = await fixture();
  try {
    await page.locator('[data-wayne-picks-filter]').click();
    await page.locator('[data-oim-filter]').click();
    await page.locator('[data-orientation-filter="vertical"]').click();
    await page.locator('input[name="q"]').fill('Story');
    await page.locator('[data-title-search-form]').evaluate(form => form.requestSubmit());
    await page.locator('[data-series-sort="foundation"]').click();
    assert.deepEqual(await ids(page), ['i-four']);
    assert.equal(await page.locator('[data-oim-count]').textContent(), '1');
    await page.reload(); await init();
    assert.deepEqual(await ids(page), ['i-four']);
    assert.equal(await pressed(page, '[data-series-sort="foundation"]'), 'true');
    assert.equal(await pressed(page, '[data-wayne-picks-filter]'), 'true');
    assert.equal(await pressed(page, '[data-oim-filter]'), 'true');
    assert.equal(await page.locator('input[name="q"]').inputValue(), 'Story');
    await page.locator('[data-series-sort="catalog"]').click();
    assert.deepEqual(await ids(page), ['i-one', 'i-four']);
    assert.equal(await pressed(page, '[data-wayne-picks-filter]'), 'true');
    assert.equal(await pressed(page, '[data-oim-filter]'), 'true');
    assert.equal(await page.locator('input[name="q"]').inputValue(), 'Story');
    await page.locator('[data-theme-clear]').click();
    assert.equal((await ids(page)).length, 5);
    assert.equal(await pressed(page, '[data-series-sort="catalog"]'), 'true');
    assert.equal(new URL(page.url()).searchParams.has('series'), false);
  } finally {await browser.close();}
});

test('Sketch excludes legacy limited works, stacks with other filters, and restores from URL and chapter context', async () => {
  const {browser, page, init} = await fixture(true, '?series=sketch');
  try {
    assert.equal(await page.locator('[data-series-sort="sketch"]').isDisabled(), false);
    assert.equal(await pressed(page, '[data-series-sort="sketch"]'), 'true');
    assert.deepEqual(await ids(page), ['i-two']);
    assert.equal(await page.locator('.edition-group-heading--limited').count(), 0);
    await page.locator('[data-theme-filter="a"]').click();
    await page.locator('[data-oim-filter]').click();
    await page.locator('input[name="q"]').fill('Other');
    await page.locator('[data-title-search-form]').evaluate(form => form.requestSubmit());
    await page.reload(); await init();
    assert.equal(await pressed(page, '[data-series-sort="sketch"]'), 'true');
    assert.equal(await pressed(page, '[data-theme-filter="a"]'), 'true');
    assert.equal(await pressed(page, '[data-oim-filter]'), 'true');
    assert.equal(await page.locator('input[name="q"]').inputValue(), 'Other');
    assert.deepEqual(await ids(page), ['i-two']);
    await page.locator('[data-theme-clear]').click();
    assert.equal((await ids(page)).length, 5);
  } finally {await browser.close();}
});

test('curation counts preview each choice within orientation, OIM, series and search without intersecting the active curation', async () => {
  const {browser, page} = await fixture();
  const count=selector=>page.locator(selector+' .catalog-theme-count').textContent();
  try {
    await page.locator('[data-oim-filter]').click();
    assert.equal(await count('[data-theme-filter="a"]'), '2');
    assert.equal(await count('[data-theme-filter="b"]'), '1');
    assert.equal(await count('[data-theme-filter="empty"]'), '0');
    assert.equal(await count('[data-wayne-picks-filter]'), '2');
    await page.locator('[data-theme-filter="a"]').click();
    assert.equal(await count('[data-theme-filter="b"]'), '1');
    assert.equal(await count('[data-wayne-picks-filter]'), '2');
    await page.locator('[data-orientation-filter="vertical"]').click();
    assert.equal(await count('[data-theme-filter="a"]'), '1');
    assert.equal(await count('[data-theme-filter="b"]'), '1');
    await page.locator('[data-series-sort="chronicle"]').click();
    assert.equal(await count('[data-theme-filter="b"]'), '0');
    assert.equal(await count('[data-wayne-picks-filter]'), '1');
    assert.equal(await page.locator('[data-wayne-picks-filter]').getAttribute('aria-label'), "Wayne's Favorites 1");
    await page.locator('input[name="q"]').fill('Outside');
    await page.locator('[data-title-search-form]').evaluate(form=>form.requestSubmit());
    assert.equal(await count('[data-theme-filter="a"]'), '0');
    assert.equal(await count('[data-wayne-picks-filter]'), '0');
    assert.equal(await page.locator('[data-theme-filter="empty"]').isDisabled(), false);
    await page.locator('[data-theme-filter="empty"]').click();
    assert.deepEqual(await ids(page), []);
    await page.locator('[data-theme-clear]').click();
    assert.equal(await count('[data-theme-filter="a"]'), '3');
    assert.equal(await count('[data-theme-filter="b"]'), '1');
    assert.equal(await count('[data-wayne-picks-filter]'), '3');
  } finally {await browser.close();}
});

test('tracking fires once per committed action with exact results, never for initialization, keystrokes, no-ops or restore',async()=>{
 const {browser,page,init}=await fixture();
 const events=()=>page.evaluate(()=>window.__filterEvents);
 try{
  assert.equal((await events()).length,0);
  await page.locator('input[name="q"]').fill('private search words');assert.equal((await events()).length,0);
  await page.locator('[data-theme-filter="a"]').click();
  await page.locator('[data-oim-filter]').click();await page.locator('[data-oim-filter]').click();
  let recorded=await events();assert.deepEqual(recorded.map(row=>row.context.collectionControl.action),['theme','oim','oim']);
  assert.deepEqual(recorded.map(row=>row.context.collectionControl.resultCount),[3,2,3]);
  assert.equal(new Set(recorded.map(row=>row.context.collectionControl.eventId)).size,3);
  assert.equal(recorded[1].context.collectionControl.selection.oim,true);assert.equal(recorded[2].context.collectionControl.selection.oim,false);
  await page.locator('[data-title-search-form]').evaluate(form=>form.requestSubmit());
  assert.equal((await events()).at(-1).context.collectionControl.resultCount,0);
  assert.ok(!JSON.stringify(await events()).includes('private search words'));
  await page.locator('[data-title-search-clear]').click();
  await page.locator('[data-series-sort="chronicle"]').click();const before=(await events()).length;
  await page.locator('[data-series-sort="chronicle"]').click();assert.equal((await events()).length,before);
  await page.locator('[data-wayne-picks-filter]').click();
  assert.equal((await events()).at(-1).context.collectionControl.selection.favorites,true);
  assert.equal((await events()).at(-1).context.collectionControl.selection.theme,null);
  await page.reload();await init();assert.equal((await events()).length,0);
  assert.equal(await pressed(page,'[data-wayne-picks-filter]'),'true');
  await page.locator('[data-theme-clear]').click();assert.equal((await events()).length,1);
  assert.equal((await events())[0].context.collectionControl.action,'clear');assert.equal((await events())[0].context.collectionControl.resultCount,5);
 }finally{await browser.close();}
});
