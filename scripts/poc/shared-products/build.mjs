import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { root, output, getProofCases } from './models.mjs';
import { sharedFeedItems, legacyPrintRedirect } from '../../../src/lib/commerce/sharedProductGroup.mjs';
import { listMerchantLandingVariants } from '../../../src/data/commerce/merchantInventory.js';
import { XMLParser, XMLBuilder } from 'fast-xml-parser';

const sha = file => fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null;
const protectedFiles = ['public/google-merchant-feed.xml', 'public/product-sitemap.xml', 'public/_redirects', 'netlify.toml', 'astro.config.mjs'];
const before = Object.fromEntries(protectedFiles.map(file => [file, sha(path.join(root, file))]));
fs.mkdirSync(output, { recursive: true });
const publicDirectory = path.join(output, 'public');
for (const file of ['pricingConfig.json', 'data/seriesRegistry.json', 'data/engrainedData.json']) {
  const target = path.join(publicDirectory, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(root, 'public', file), target);
}
// Source-controlled physical graduation files are emitted only into the local proof.
const expeditionRegistry = JSON.parse(fs.readFileSync(path.join(root, 'src/data/Other/Expeditions/registry.json')));
for (const expedition of expeditionRegistry) {
  const target = path.join(publicDirectory, 'expedition-graduations', expedition.slug + '.json');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const source = path.join(root, expedition.sourceDataset.replace(/\.mjs$/, '.graduated.json'));
  fs.writeFileSync(target, JSON.stringify({ graduated: JSON.parse(fs.readFileSync(source)), href: expedition.graduationHref }));
}
const cases = await getProofCases();
fs.writeFileSync(path.join(output, 'cases.json'), JSON.stringify(cases.map(({ galleryData, ...proof }) => proof), null, 2));
const candidate = cases.filter(x => !x.fixture && !x.expeditionSlug).flatMap(x => sharedFeedItems(x.group));
fs.writeFileSync(path.join(output, 'merchant-candidate.json'), JSON.stringify(candidate, null, 2));
const oldOffers = new Map(listMerchantLandingVariants().map(entry => [entry.offer.id, entry.offer]));
fs.writeFileSync(path.join(output, 'redirects-proposal.txt'), candidate.map(item => {
  const url = new URL(item.link);
  const oldPath = new URL(oldOffers.get(item.id).link).pathname;
  return `${oldPath} ${legacyPrintRedirect(oldPath, url.pathname)} 302!`;
}).join('\n') + '\n');
const feed = new XMLParser({ parseTagValue: false, ignoreAttributes: false }).parse(fs.readFileSync(path.join(root, 'public/google-merchant-feed.xml'), 'utf8'));
const updated = new Map(candidate.map(item => [item.id, item]));
const changes = [];
for (const item of [feed.rss.channel.item].flat()) {
  const replacement = updated.get(item['g:id']);
  if (!replacement) continue;
  if (item['g:price'] !== replacement.price || item['g:availability'] !== replacement.availability
      || item['g:item_group_id'] !== replacement.item_group_id) throw Error('Pilot would change more than landing links: ' + item['g:id']);
  changes.push({ id: item['g:id'], groupId: item['g:item_group_id'], before: item['g:link'], after: replacement.link });
  item['g:link'] = replacement.link;
}
fs.writeFileSync(path.join(output, 'pilot-google-merchant-feed.xml'), new XMLBuilder({ format: true, ignoreAttributes: false }).build(feed));
fs.writeFileSync(path.join(output, 'pilot-manifest.json'), JSON.stringify({ status: 'LOCAL PROPOSAL ONLY; DO NOT PUBLISH',
  existingOffers: [feed.rss.channel.item].flat().length, changedLinks: changes.length,
  unchangedProductIdsAndOtherFields: true, expeditionOffers: 0, changes }, null, 2));
async function run(label, args) {
  const log = fs.createWriteStream(path.join(output, label + '.log'));
  const started = performance.now();
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env,
      NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=12288' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
    child.on('error', reject); child.on('close', resolve);
  });
  await new Promise(resolve => log.end(resolve));
  if (code !== 0) throw Error(label + ' failed; inspect ' + path.join(output, label + '.log'));
  return { label, seconds: (performance.now() - started) / 1000 };
}
// Astro writes its generated content types beneath the project root even when
// cacheDir/outDir are isolated. Preserve the normal project's generated types.
const sharedTypes = path.join(root, '.astro/content.d.ts');
const originalTypes = fs.existsSync(sharedTypes) ? fs.readFileSync(sharedTypes) : null;
let build;
try {
  build = await run('astro-build', ['node_modules/astro/astro.js', 'build', '--config', 'scripts/poc/shared-products/astro.config.mjs']);
} finally {
  if (originalTypes) fs.writeFileSync(sharedTypes, originalTypes);
}
const reference = path.join(output, 'sanitize-reference-' + Date.now());
fs.cpSync(path.join(output, 'dist'), reference, { recursive: true });
const sanitize = await run('sanitize', ['scripts/sanitize-public-output.cjs', path.relative(root, reference), '--profile']);
const fastSanitize = await run('sanitize-fast', ['scripts/sanitize-public-output-fast.mjs', 'tmp/shared-products/dist', '--concurrency=16']);
let compared = 0;
function compare(directory, relative = '') {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory()) compare(path.join(directory, entry.name), next);
    else { if (sha(path.join(reference, next)) !== sha(path.join(output, 'dist', next))) throw Error('Sanitizer byte mismatch: ' + next); compared++; }
  }
}
compare(reference);
for (const [file, hash] of Object.entries(before)) if (sha(path.join(root, file)) !== hash) throw Error('Protected production input changed: ' + file);
const report = { createdAt: new Date().toISOString(), output, pages: cases.filter(x => !x.expeditionSlug).length + 4,
  canonicalChapterPages: cases.filter(x => !x.expeditionSlug).length, independentLegacyControlPages: 2, expeditionRegressionGalleryPages: 1,
  candidateOffers: candidate.length,
  expeditionFeedOffers: candidate.filter(x => x.id.includes('expedition-')).length,
  build, sanitize, fastSanitize, sanitizerEquivalentFiles: compared, protectedProductionInputsUnchanged: true, deployed: false, newRuntimeFunctions: 0,
  caveat: 'Representative isolated static build, not a full-site before/after benchmark. Existing production variant files remain in dist.' };
fs.writeFileSync(path.join(root, 'docs/shared-product-group-proof-build-2026-12-07.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
