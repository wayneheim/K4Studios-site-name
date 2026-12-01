import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { build } from "esbuild";
import sharp from "sharp";

const browser = await chromium.launch({ headless: true });
const results = [];
try {
  for (const [name, width, height] of [
    ["desktop", 1280, 1000],
    ["mobile", 390, 844],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Verify UI actions without recording a real review or queuing a real gallery job.
    await page.route("**/__k4stats/images/scan", (route) =>
      route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ job: { state: "queued" } }),
      }),
    );
    await page.route("**/__k4stats/images/review", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ completedAt: new Date().toISOString() }),
      }),
    );
    await page.goto("http://127.0.0.1:4340/");
    await page.locator("#image-manager-open").click();
    const dialog = page.locator("#image-manager-dialog");
    await dialog.waitFor({ state: "visible" });
    await page.waitForFunction(
      count => document.querySelectorAll('#image-manager-gallery option').length === count,
      JSON.parse(fs.readFileSync('tmp/image-migration/plan.json')).galleries.length + 1,
    );
    assert.equal(await page.locator("#image-manager-scan").isDisabled(), true);
    const gallery = await page
      .locator("#image-manager-gallery option")
      .nth(1)
      .getAttribute("value");
    await page.locator("#image-manager-gallery").selectOption(gallery);
    assert.equal(await page.locator("#image-manager-scan").isEnabled(), true);
    await page.locator("#image-manager-scan").click();
    await page
      .locator("#image-manager-message")
      .filter({ hasText: "Scan queued for" })
      .waitFor();
    await page.locator("#image-manager-completed").click();
    await page
      .locator("#image-manager-message")
      .filter({ hasText: "Review complete." })
      .waitFor();
    const dimensions = await dialog.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      scroll: element.scrollWidth,
      client: element.clientWidth,
    }));
    assert.ok(
      dimensions.width <= width && dimensions.scroll <= dimensions.client + 1,
    );
    await page.screenshot({ path: `tmp/image-migration/manager-${name}.png` });
    await page.keyboard.press("Escape");
    assert.equal(await dialog.isVisible(), false);
    assert.deepEqual(errors, []);
    results.push({ name, passed: true, dialog: dimensions });
    await page.close();
  }
  const bundle = await build({
    entryPoints: ["src/utils/imageDelivery.js"],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "ImageDelivery",
    platform: "browser",
    define: { "import.meta.env": "{}" },
  });
  const jpeg = await sharp({
    create: { width: 16, height: 20, channels: 3, background: "#754321" },
  })
    .jpeg()
    .toBuffer();
  const page = await browser.newPage();
  const jpegRequests = [];
  await page.route("http://127.0.0.1:4340/img/i-test/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith(".webp"))
      return route.fulfill({ status: 404, body: "Not ready" });
    jpegRequests.push(url.href);
    return route.fulfill({
      status: 200,
      contentType: "image/jpeg",
      body: jpeg,
    });
  });
  await page.setContent(
    '<base href="http://127.0.0.1:4340/"><picture><source type="image/webp" srcset="/img/i-test/s/test.webp 400w, /img/i-test/m/test.webp 600w"><img id="art" src="/img/i-test/s/test.webp" srcset="/img/i-test/s/test.webp 400w, /img/i-test/m/test.webp 600w"></picture>',
  );
  await page.addScriptTag({
    content:
      bundle.outputFiles[0].text +
      ';ImageDelivery.installImageDeliveryFallback(document,"http://127.0.0.1:4340");',
  });
  // Width-descriptor srcsets density-correct naturalWidth; test decoding, not raw file width.
  await page.waitForFunction(() => {
    const image = document.getElementById("art");
    return image.naturalWidth > 0 && image.currentSrc.includes(".jpg?");
  });
  assert.ok(
    jpegRequests.length > 0 &&
      jpegRequests.every((url) => url.includes("__k4delivery=")),
  );
  assert.ok(
    !(await page.locator("#art").getAttribute("srcset")).includes(".webp"),
  );
  for (const filename of ["second", "test", "test"]) {
    const requested = page.waitForRequest((request) =>
      request.url().includes("/" + filename + ".webp"),
    );
    await page.evaluate((filename) => {
      const image = document.getElementById("art");
      const sources = `/img/i-test/s/${filename}.webp 400w, /img/i-test/m/${filename}.webp 600w`;
      const source = image.closest("picture").querySelector("source");
      source.type = "image/webp";
      source.srcset = sources;
      image.srcset = sources;
      image.src = `/img/i-test/s/${filename}.webp`;
    }, filename);
    await requested;
    await page.waitForFunction((filename) => {
      const image = document.getElementById("art");
      return (
        image.naturalWidth > 0 &&
        image.currentSrc.includes("/" + filename + ".jpg?")
      );
    }, filename);
  }
  results.push({
    responsiveJpegFallback: true,
    reusedImageElement: true,
    repeatOriginalUrl: true,
  });
  fs.writeFileSync(
    "docs/image-manager-browser-evidence-2026-11-29.json",
    JSON.stringify(results, null, 2) + "\n",
  );
  console.log(JSON.stringify(results));
} finally {
  await browser.close();
}
