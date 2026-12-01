import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
const origin = process.argv[2] || "http://127.0.0.1:4322";
const evidencePath = process.argv[3] || "docs/image-delivery-page-evidence-2026-11-29.json";
const browser = await chromium.launch({ headless: true });
const gallery =
  "/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color";
const cases = [
  ["home", "/", 1280, 900],
  ["gallery-home", gallery, 1280, 900],
  ["all", gallery + "/all", 1280, 900],
  ["chapter", gallery + "/i-rTwWXgw", 1280, 900],
  ["all-mobile", gallery + "/all", 390, 844],
  ["chapter-mobile", gallery + "/i-rTwWXgw", 390, 844],
];
const results = [];
try {
  for (const [name, path, width, height] of cases) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [],
      responses = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.url().startsWith(origin + "/img/") || r.url().includes("127.0.0.1:4340/img/"))
        responses.push({
          url: new URL(r.url()).pathname,
          status: r.status(),
          type: r.headers()["content-type"],
          source: r.headers()["x-k4-image-source"],
        });
    });
    await page.route("**/edge.k4studios.com/**", (r) =>
      r.fulfill({ status: 204, body: "" }),
    );
    await page.route("**/__k4e*", (r) => r.fulfill({ status: 204, body: "" }));
    await page.route("**/_state*", (r) => r.fulfill({ status: 204, body: "" }));
    const response = await page.goto(origin + path, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    assert.equal(response.status(), 200, name);
    await page.waitForFunction(
      () =>
        [...document.images]
          .filter((i) => {
            const r = i.getBoundingClientRect();
            return (
              r.width > 1 &&
              r.height > 1 &&
              r.bottom > 0 &&
              r.top < innerHeight &&
              r.right > 0 &&
              r.left < innerWidth
            );
          })
          .every((i) => i.complete && i.naturalWidth > 0),
      { timeout: 30000 },
    );
    if (name.startsWith("all")) {
      await page.evaluate(() => window.scrollBy(0, innerHeight));
      await page.waitForFunction(
        () =>
          [...document.images]
            .filter((i) => {
              const r = i.getBoundingClientRect();
              return (
                r.width > 1 &&
                r.height > 1 &&
                r.bottom > 0 &&
                r.top < innerHeight
              );
            })
            .every((i) => i.complete && i.naturalWidth > 0),
        { timeout: 30000 },
      );
    }
    if (name === "chapter") {
      await page.waitForFunction(() =>
        [...document.querySelectorAll("astro-island")]
          .filter((i) =>
            i.getAttribute("component-url")?.includes("ChapterGallery"),
          )
          .every((i) => !i.hasAttribute("ssr")),
      );
      const grid = page.locator("[data-grid-btn]:visible").first();
      await grid.waitFor({ timeout: 30000 });
      await grid.click();
      await page
        .locator('[aria-label="Exit Chapter Index"]')
        .first()
        .waitFor({ timeout: 30000 });
      await page.waitForFunction(
        () =>
          [...document.images].some(
            (i) =>
              i.currentSrc.includes(".webp") &&
              i.complete &&
              i.naturalWidth > 0,
          ),
        { timeout: 30000 },
      );
    }
    if (name !== "chapter-mobile") {
      const webp = page
        .locator('img[src*="/img/"][src*=".webp"]:visible')
        .first();
      await webp.waitFor({ timeout: 30000 });
      await webp.scrollIntoViewIfNeeded();
      await page.waitForFunction(() =>
        [...document.images].some(
          (i) =>
            i.currentSrc.includes("/img/") &&
            i.currentSrc.includes(".webp") &&
            i.complete &&
            i.naturalWidth > 0,
        ),
      );
    }
    await page.waitForFunction(() =>
      [...document.images]
        .filter((i) => {
          const r = i.getBoundingClientRect();
          return (
            i.src.includes("/img/") &&
            r.width > 1 &&
            r.height > 1 &&
            r.bottom > 0 &&
            r.top < innerHeight
          );
        })
        .every((i) => i.complete && i.naturalWidth > 0),
    );
    const images = await page.locator("img").evaluateAll((imgs) =>
      imgs
        .filter((i) => {
          const r = i.getBoundingClientRect();
          return (
            i.src.includes("/img/") &&
            r.width > 1 &&
            r.height > 1 &&
            r.bottom > 0 &&
            r.top < innerHeight
          );
        })
        .map((i) => ({
          src: i.currentSrc,
          width: i.naturalWidth,
          height: i.naturalHeight,
        })),
    );
    assert.ok(images.length > 0 && images.every((i) => i.width > 0), name);
    assert.ok(
      responses.some(
        (r) =>
          r.status === 200 &&
          r.source === "r2" &&
          (name === "chapter-mobile" || r.type?.startsWith("image/webp")),
      ),
      name + " must decode its real R2 representation",
    );
    await page.screenshot({
      path: "tmp/image-migration/page-" + name + ".png",
    });
    results.push({
      name,
      path,
      viewport: { width, height },
      visibleImages: images.length,
      webpResponses: responses.filter((r) => r.type?.startsWith("image/webp"))
        .length,
      imageErrors: responses.filter((r) => r.status >= 400),
      pageErrors: errors,
    });
    fs.writeFileSync(
      evidencePath,
      JSON.stringify(results, null, 2) + "\n",
    );
    console.log("PASS " + name + " (" + images.length + " visible images)");
    await page.close();
  }
  fs.writeFileSync(
    evidencePath,
    JSON.stringify(results, null, 2) + "\n",
  );
} finally {
  await browser.close();
}
