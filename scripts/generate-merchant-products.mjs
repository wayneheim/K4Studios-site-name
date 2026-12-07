// Builds a reviewable Merchant Center candidate from the archived live feed and
// the same catalog/series inventory used by the storefront. This script does
// not touch public/google-merchant-feed.xml unless --publish is explicit.

import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { XMLParser } from "fast-xml-parser";

import { listMerchantLandingVariants } from "../src/data/commerce/merchantInventory.js";
import { galleryData as engrainedGalleryData } from "../src/data/Other/K4-Select-Series/Engrained/Engrained-Series.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "..");
const SITE_URL = "https://www.k4studios.com";
const DEFAULT_ARCHIVE = path.join(REPO_ROOT, "docs", "merchant-feed-flip-2026-11-30", "archive", "google-merchant-feed.live-before.xml");
const DEFAULT_CANDIDATE_DIR = path.join(REPO_ROOT, "docs", "merchant-feed-flip-2026-11-30", "candidate");
const PUBLIC_DIR = path.join(REPO_ROOT, "public");
const GOOGLE_PRODUCT_CATEGORY = "500044";
const FIELD_ORDER = [
  "g:id", "g:title", "g:description", "g:link", "g:image_link", "g:availability", "g:price",
  "g:condition", "g:brand", "g:mpn", "g:identifier_exists", "g:google_product_category",
  "g:product_type", "g:size", "g:item_group_id", "g:material", "g:custom_label_0",
];
const RETAINED_ALLOWED_DIFFS = new Set(["g:link", "g:item_group_id", "g:material", "g:custom_label_0"]);

export function xmlEscape(value = "") {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&apos;");
}

export function parseMerchantFeed(xml) {
  const parsed = new XMLParser({ ignoreAttributes: false, parseTagValue: false, trimValues: true }).parse(xml);
  const items = parsed?.rss?.channel?.item || [];
  return (Array.isArray(items) ? items : [items]).map((item) => Object.fromEntries(Object.entries(item).map(([key, value]) => [key, String(value ?? "")])));
}

function cleanText(value = "") {
  return String(value || "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
}

function trimAtWord(value, length) {
  const text = cleanText(value);
  if (text.length <= length) return text;
  const slice = text.slice(0, length + 1);
  const boundary = slice.lastIndexOf(" ");
  return (boundary > length * 0.6 ? slice.slice(0, boundary) : text.slice(0, length)).trim();
}

function baselineImageId(item) {
  return String(item?.["g:id"] || "").replace(/-sketch$/i, "");
}

function titleSubject(record, baseline) {
  const baselineTitle = cleanText(baseline?.["g:title"] || "").replace(/^Open Edition 5 x 7 Physical Photographic Print\s*-\s*/i, "");
  return baselineTitle || cleanText(record.image?.title || record.image?.alt || record.offer.imageId || "Fine Art Photograph");
}

function merchantSize(size) {
  return `${cleanText(size).replace(/\"/g, "").replace(/\s*[xX\u00d7]\s*/g, " x ")} in`;
}

function productType(galleryPath) {
  return String(galleryPath || "Fine Art Photography").replace(/^\/+/, "").replace(/-/g, " ").replace(/\//g, " > ");
}

function buildNewItem(record, baseline) {
  const { offer, image, galleryPath } = record;
  const subject = titleSubject(record, baseline);
  const limited = offer.lane === "limited";
  const title = trimAtWord(`${limited ? "Signed Limited Edition" : offer.seriesLabel} ${merchantSize(offer.size)} Physical ${offer.seriesKey === "engrained" ? "Wood-Panel" : "Photographic"} Print - ${subject}`, 150);
  const description = trimAtWord(`${subject}. ${offer.product.description} This is a tangible physical artwork shipped to the delivery address.`, 5000);
  const sourceImageId = offer.seriesKey === "engrained" ? image.id : offer.imageId;
  return {
    "g:id": offer.id,
    "g:title": title,
    "g:description": description,
    "g:link": offer.link,
    "g:image_link": baseline?.["g:image_link"] || `${SITE_URL}/img/${sourceImageId}/l.jpg`,
    "g:availability": offer.availability,
    "g:price": `${Number(offer.price).toFixed(2)} ${offer.currency}`,
    "g:condition": "new",
    "g:brand": "K4 Studios",
    "g:mpn": offer.id,
    "g:identifier_exists": "no",
    "g:google_product_category": GOOGLE_PRODUCT_CATEGORY,
    "g:product_type": baseline?.["g:product_type"] || productType(galleryPath),
    "g:size": merchantSize(offer.size),
    "g:item_group_id": offer.groupId,
    "g:material": offer.material,
    "g:custom_label_0": offer.seriesLabel,
  };
}

export function buildCandidateItems({ baselineItems, variants }) {
  const baselineById = new Map(baselineItems.map((item) => [item["g:id"], item]));
  const baselineByImageId = new Map(baselineItems.map((item) => [baselineImageId(item), item]));
  const items = [];
  const offerById = new Map();
  for (const record of variants) {
    const { offer } = record;
    if (offerById.has(offer.id)) throw new Error(`Duplicate Merchant offer id: ${offer.id}`);
    offerById.set(offer.id, offer);
    const exact = baselineById.get(offer.id);
    const artworkBaseline = baselineByImageId.get(offer.groupId) || baselineByImageId.get(offer.linkedImageId) || baselineByImageId.get(offer.imageId);
    // Inventory owns the static route contract. Archived bases are consulted
    // only as metadata fallbacks, never to redirect an Engrained variant onto
    // its linked paper artwork page.
    const link = offer.link;
    if (exact) {
      items.push({ ...exact, "g:link": link, "g:item_group_id": offer.groupId, "g:material": offer.material, "g:custom_label_0": offer.seriesLabel });
    } else {
      items.push(buildNewItem({ ...record, offer: { ...offer, link } }, artworkBaseline));
    }
  }
  items.sort((left, right) => left["g:id"].localeCompare(right["g:id"]));
  return { items, offerById };
}

export function renderMerchantFeed(items) {
  const rendered = items.map((item) => {
    const fields = [...FIELD_ORDER, ...Object.keys(item).filter((key) => !FIELD_ORDER.includes(key))];
    return `    <item>\n${fields.filter((key) => item[key] !== undefined && item[key] !== "").map((key) => `      <${key}>${xmlEscape(item[key])}</${key}>`).join("\n")}\n    </item>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n    <title>K4 Studios Fine Art Prints</title>\n    <link>${SITE_URL}/</link>\n    <description>Physical fine art prints from K4 Studios.</description>\n${rendered}\n  </channel>\n</rss>\n`;
}

export function renderProductSitemap(items, lastmod = new Date().toISOString()) {
  const rendered = items.map((item) => `  <url>\n    <loc>${xmlEscape(item["g:link"])}</loc>\n    <lastmod>${xmlEscape(lastmod)}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rendered}\n</urlset>\n`;
}

export function validateCandidateLinks(items, variants) {
  const expectedById = new Map(variants.map(({ offer }) => [offer.id, offer.link]));
  return items.flatMap((item) => {
    const expected = expectedById.get(item["g:id"]);
    return expected === item["g:link"] ? [] : [{ id: item["g:id"], candidate: item["g:link"], inventory: expected || null }];
  });
}

function itemDiff(before, after) {
  const fields = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...fields].filter((field) => before?.[field] !== after?.[field]).map((field) => ({ field, before: before?.[field] ?? null, after: after?.[field] ?? null }));
}

function countLanes(items, offerById) {
  const counts = { open: 0, limited: 0, engrained: 0, unknown: 0 };
  for (const item of items) {
    const lane = offerById?.get(item["g:id"])?.lane || (/-sketch$/i.test(item["g:id"]) ? "open" : "unknown");
    counts[lane] = (counts[lane] || 0) + 1;
  }
  return counts;
}

export function buildDiffReport({ baselineItems, candidateItems, offerById, engrainedExclusions = [], engrainedWarnings = [] }) {
  const before = new Map(baselineItems.map((item) => [item["g:id"], item]));
  const after = new Map(candidateItems.map((item) => [item["g:id"], item]));
  const retained = [...before.keys()].filter((id) => after.has(id));
  const deleted = [...before.keys()].filter((id) => !after.has(id));
  const added = [...after.keys()].filter((id) => !before.has(id));
  const changed = retained.map((id) => ({ id, changes: itemDiff(before.get(id), after.get(id)) }));
  const unexpectedChanges = changed.flatMap(({ id, changes }) => changes.filter(({ field }) => !RETAINED_ALLOWED_DIFFS.has(field)).map((change) => ({ id, ...change })));
  const engrainedGroups = new Set([...offerById.values()].filter((offer) => offer.lane === "engrained").map((offer) => offer.groupId));
  const paperLimitedGroups = new Set([...offerById.values()].filter((offer) => offer.lane === "limited").map((offer) => offer.groupId));
  const limitedOpenFeedExclusions = deleted.filter((id) => /-sketch$/i.test(id) && offerById && !offerById.has(id));
  const engrainedOpenPaperExclusions = limitedOpenFeedExclusions.filter((id) => {
    const groupId = baselineImageId(before.get(id));
    return engrainedGroups.has(groupId) && !paperLimitedGroups.has(groupId);
  });
  const registryLimitedOpenFeedExclusions = limitedOpenFeedExclusions.filter((id) => !engrainedOpenPaperExclusions.includes(id));
  return {
    generatedAt: new Date().toISOString(),
    gate: { passed: unexpectedChanges.length === 0, unexpectedRetainedFieldChanges: unexpectedChanges.length },
    counts: {
      before: baselineItems.length,
      after: candidateItems.length,
      retained: retained.length,
      added: added.length,
      deleted: deleted.length,
      beforeByLane: countLanes(baselineItems),
      afterByLane: countLanes(candidateItems, offerById),
    },
    changed,
    added,
    deleted,
    addedDetails: added.map((id) => ({ id, fields: after.get(id) })),
    deletedDetails: deleted.map((id) => ({ id, fields: before.get(id) })),
    unexpectedChanges,
    limitedOpenFeedExclusions,
    registryLimitedOpenFeedExclusions,
    engrainedOpenPaperExclusions,
    engrainedExclusions,
    engrainedWarnings,
    decisions: {
      artistProofs: "Excluded. AP products are synthesized inventory, not approved catalog rungs for this feed flip.",
      limitedExclusivity: "Artwork with an actually offered Chronicle or Legend size has no Sketch or Foundation feed variants.",
      engrainedExclusivity: "A valid Engrained release is a limited offer for its linked artwork group; open paper feed variants are excluded even where the current paper-page filter still exposes them.",
      engrainedInventory: "Visible priced Engrained records are included unless explicitly offline/sold-out. Declared zero inventory is emitted out_of_stock; missing inventory is treated as not declaring an offline state.",
      publicFeedSafety: "Candidate output only unless --publish is explicitly supplied.",
    },
  };
}

function renderReportMarkdown(report) {
  const c = report.counts;
  return `# Merchant feed candidate report\n\nGate: **${report.gate.passed ? "PASS" : "FAIL"}**\n\n| Metric | Before | Candidate |\n|---|---:|---:|\n| Total | ${c.before} | ${c.after} |\n| Open | ${c.beforeByLane.open} | ${c.afterByLane.open} |\n| Limited | ${c.beforeByLane.limited} | ${c.afterByLane.limited} |\n| Engrained | ${c.beforeByLane.engrained} | ${c.afterByLane.engrained} |\n\n- Retained: ${c.retained}\n- Added: ${c.added}\n- Deleted: ${c.deleted}\n- Retained unexpected field changes: ${report.unexpectedChanges.length}\n- Removed Sketch items for limited-lane artwork: ${report.limitedOpenFeedExclusions.length}\n- Removed for Chronicle/Legend registry lane: ${report.registryLimitedOpenFeedExclusions.length}\n- Removed because linked Engrained is limited: ${report.engrainedOpenPaperExclusions.length}\n- Engrained product exclusions: ${report.engrainedExclusions.length}\n- Engrained data warnings: ${report.engrainedWarnings.length}\n\nAP variants are intentionally excluded. Candidate generation never overwrites the public feed without \`--publish\`.\n\n## Promotion guard\n\n- Regenerate/review candidate: \`node scripts/generate-merchant-products.mjs\`\n- Promote feed and product sitemap: \`node scripts/generate-merchant-products.mjs --publish\`\n\nDo not publish before local landing-page validation. After promotion, the normal build must use explicit publish mode (or an equivalent reviewed promotion step) to keep both public artifacts synchronized.\n`;
}

function parseArgs(argv) {
  const options = { archive: DEFAULT_ARCHIVE, outputDir: DEFAULT_CANDIDATE_DIR, publish: false };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--archive") options.archive = path.resolve(REPO_ROOT, argv[++index]);
    else if (argv[index] === "--output-dir") options.outputDir = path.resolve(REPO_ROOT, argv[++index]);
    else if (argv[index] === "--publish") options.publish = true;
    else throw new Error(`Unknown argument: ${argv[index]}`);
  }
  return options;
}

function getEngrainedExclusions(includedOfferIds) {
  return engrainedGalleryData.filter((image) => image?.id && image.id !== "i-k4studios" && !includedOfferIds.has(`${image.id}-engrained`)).map((image) => ({
    id: image.id,
    visibility: image.visibility ?? null,
    availability: image.availability ?? null,
    reason: !image.linkedImageId ? "missing-linked-paper-image" : !image.price ? "missing-price" : !image.imageSize ? "missing-size" : "hidden-or-offline",
  }));
}

function getEngrainedWarnings() {
  return engrainedGalleryData
    .filter((image) => image?.id && image.id !== "i-k4studios" && !image.linkedImageId && image.price && image.imageSize)
    .map((image) => ({ id: image.id, warning: "missing-linked-paper-identity", groupIdFallback: image.id }));
}

export async function generateMerchantCandidate(options) {
  const baselineItems = parseMerchantFeed(await readFile(options.archive, "utf8"));
  const variants = listMerchantLandingVariants();
  const { items, offerById } = buildCandidateItems({ baselineItems, variants });
  const linkMismatches = validateCandidateLinks(items, variants);
  if (linkMismatches.length > 0) throw new Error(`Candidate route gate failed: ${linkMismatches.length} links do not match static inventory`);
  const report = buildDiffReport({ baselineItems, candidateItems: items, offerById, engrainedExclusions: getEngrainedExclusions(new Set(items.map((item) => item["g:id"]))), engrainedWarnings: getEngrainedWarnings() });
  report.gate.candidateLinksMatchInventory = true;
  if (!report.gate.passed) throw new Error(`Candidate gate failed: ${report.unexpectedChanges.length} unexpected retained field changes`);
  const publicArtifactDir = options.publish ? PUBLIC_DIR : options.outputDir;
  await Promise.all([mkdir(options.outputDir, { recursive: true }), mkdir(publicArtifactDir, { recursive: true })]);
  const feedPath = path.join(publicArtifactDir, "google-merchant-feed.xml");
  const sitemapPath = path.join(publicArtifactDir, "product-sitemap.xml");
  const reportPath = path.join(options.outputDir, "merchant-feed-diff.json");
  const markdownPath = path.join(options.outputDir, "README.md");
  await Promise.all([
    writeFile(feedPath, renderMerchantFeed(items), "utf8"),
    writeFile(sitemapPath, renderProductSitemap(items, report.generatedAt), "utf8"),
    writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8"),
    writeFile(markdownPath, renderReportMarkdown(report), "utf8"),
  ]);
  return { feedPath, sitemapPath, reportPath, markdownPath, report, feedBytes: (await stat(feedPath)).size };
}

async function main() {
  if(process.env.K4_MERCHANT_RECOVERY === '1') {
    const {prepareMerchantReleaseInputs}=await import('./lib/merchant-release-inputs.mjs');
    prepareMerchantReleaseInputs({mode:'legacy',refreshCommercialData:true});return;
  }
  const {sharedMerchantEnabled} = await import('../src/data/commerce/sharedCatalog.server.js');
  if(sharedMerchantEnabled()) {
    const {prepareMerchantReleaseInputs}=await import('./lib/merchant-release-inputs.mjs');
    prepareMerchantReleaseInputs({refreshCommercialData:process.env.K4_MERCHANT_MIGRATION_CHECK!=='1'});return;
  }
  const options = parseArgs(process.argv.slice(2));
  const result = await generateMerchantCandidate(options);
  console.log(`[gen:merchant-products] ${options.publish ? "PUBLIC WRITE EXPLICITLY REQUESTED" : "Candidate only; public feed unchanged"}`);
  console.log(`[gen:merchant-products] Products: ${result.report.counts.after} (${Math.round(result.feedBytes / 1024)} KB)`);
  console.log(`[gen:merchant-products] Gate: ${result.report.gate.passed ? "PASS" : "FAIL"}`);
  console.log(`[gen:merchant-products] ${path.relative(REPO_ROOT, result.feedPath)}`);
  console.log(`[gen:merchant-products] ${path.relative(REPO_ROOT, result.sitemapPath)}`);
  console.log(`[gen:merchant-products] ${path.relative(REPO_ROOT, result.reportPath)}`);
}

if (path.resolve(process.argv[1] || "") === SCRIPT_PATH) {
  main().catch((error) => { console.error("[gen:merchant-products] Failed:", error); process.exitCode = 1; });
}
