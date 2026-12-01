import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';

const origin = process.argv[2] || 'http://127.0.0.1:4335';
const path = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color/i-ncFcHDM';
const browser = await chromium.launch({ headless: true });
try {
  for (const mobile of [false, true]) {
    const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, isMobile: mobile, hasTouch: mobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(45000);
    await page.goto(`${origin}${path}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.locator('astro-island[component-url*="ChapterGalleryDirect"]:not([ssr])').waitFor({ state: 'attached' });
    const notesButton = page.getByRole('button', { name: 'View Collector Notes', exact: true });
    const openNotes = async () => {
      await notesButton.click();
      await page.waitForFunction(() => [...document.querySelectorAll('#notes-popup-container')].some(element => getComputedStyle(element.parentElement).display !== 'none' && element.textContent.trim().length > 50));
      assert.equal(await notesButton.getAttribute('title'), 'Hide Collector Notes');
    };
    const closed = async action => {
      await page.waitForFunction(() => [...document.querySelectorAll('#notes-popup-container')].every(element => getComputedStyle(element.parentElement).display === 'none'));
      assert.equal(await notesButton.getAttribute('title'), 'View Collector Notes', action);
      console.log(`${mobile ? 'mobile' : 'desktop'}: ${action} closes notes`);
    };
    const navigate = async direction => {
      const previousUrl = page.url();
      await page.locator(`[data-${direction}-btn]:visible`).first().click();
      await page.waitForURL(url => url.href !== previousUrl);
      await closed(direction);
    };

    await openNotes();
    await navigate('next');
    await openNotes();
    await navigate('prev');

    if (!mobile) {
      await openNotes();
      await page.getByRole('button', { name: 'Enlarge image', exact: true }).click();
      await page.getByRole('button', { name: 'Exit', exact: true }).click();
      await closed('zoom return');
    }

    await openNotes();
    await page.getByRole('button', { name: 'Play K4 Slideshow', exact: true }).click();
    await page.locator('.gallery-slideshow').waitFor();
    await page.mouse.move(10, 10);
    await page.getByRole('button', { name: 'Exit slideshow', exact: true }).click();
    await closed('slideshow return');

    await openNotes();
    await page.locator('.more-about-image > summary').click();
    await closed('More about this image');
    assert.ok(await page.locator('.more-about-image').evaluate(element => element.open));
    assert.ok(await page.locator('.more-about-image [data-notes-canonical]').count(), 'Notes remain available in the details panel');
    await page.locator('.more-about-image > summary').click();

    await openNotes();
    await page.locator('[data-cart-btn]:visible').click();
    const ordering = page.locator('[data-k4-native-collection-cart]');
    await ordering.waitFor();
    await ordering.getByRole('button', { name: /Close/ }).first().click();
    await closed('Order return');

    await openNotes();
    let previousUrl = page.url();
    await page.keyboard.press('ArrowRight');
    await page.waitForURL(url => url.href !== previousUrl);
    await closed('keyboard navigation');
    await openNotes();
    previousUrl = page.url();
    await page.goBack();
    await page.waitForURL(url => url.href !== previousUrl);
    await closed('browser Back');

    await openNotes();
    await page.locator('[data-grid-btn]:visible').first().click();
    await page.waitForFunction(() => ![...document.querySelectorAll('#notes-popup-container')].some(element => getComputedStyle(element.parentElement).display !== 'none'));
    console.log(`${mobile ? 'mobile' : 'desktop'}: Grid View closes notes`);
    await page.locator('.cursor-pointer.will-change-transform').first().click();
    await closed('grid chapter selection');
    await openNotes();
    console.log(`${mobile ? 'mobile' : 'desktop'}: notes reopen with content after grid return`);
    assert.deepEqual(errors, [], `${mobile ? 'mobile' : 'desktop'} browser errors`);
    await context.close();
  }
} catch (error) {
  const page = browser.contexts().flatMap(context => context.pages()).at(-1);
  if (page) {
    fs.writeFileSync('tmp-collector-notes-failure.html', await page.content());
    await page.screenshot({ path: 'tmp-collector-notes-failure.png', fullPage: true });
  }
  throw error;
} finally { await browser.close(); }
