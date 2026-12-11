import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { themes } from '../src/data/themes/themes.mjs';
import { getThemeGalleryPath } from '../src/utils/themeLinks.mjs';
import { getThemeDatasets, mergeThemeImages } from '../src/utils/themeImages.mjs';

// Match ChapterGalleryBase's public visibility and zero-based theme membership.
const rows = [];
for (const theme of themes.filter(theme => theme.visible !== false)) {
  const row = { name: theme.name, slug: theme.slug, dataset: theme.dataset,
    url: `${getThemeGalleryPath(theme)}?theme=${encodeURIComponent(theme.slug)}&view=grid` };
  try {
    const sources = await Promise.all(getThemeDatasets(theme).map(async dataset => {
      const { galleryData } = await import(new URL(`../${dataset}`, import.meta.url));
      if (!Array.isArray(galleryData)) throw new Error(`Dataset has no galleryData array: ${dataset}`);
      await fs.access(fileURLToPath(new URL(`../src/pages${getThemeGalleryPath({ dataset })}/index.astro`, import.meta.url)));
      return { dataset, galleryData };
    }));
    const assigned = new Set(sources.flatMap(source => source.galleryData
      .filter(image => image?.id && typeof image.themes?.[theme.slug] !== 'undefined')
      .map(image => image.id.toLowerCase())));
    const visible = mergeThemeImages(theme, sources);
    Object.assign(row, { datasets: getThemeDatasets(theme), assigned: assigned.size, visible: visible.length,
      firstVisible: visible[0]?.id || null, recordedCount: theme.imageCount,
      firstVisibleGallery: visible[0]?.themeGalleryPath || null,
      recordedFirstPresent: visible.some(image => image.id === theme.firstImage) });
    if (!visible.length) throw new Error('Theme has no public images at its linked gallery');
    if (theme.imageCount !== visible.length || theme.firstImage !== visible[0]?.id) throw new Error('Registry count or first image does not match its source galleries');
    if (visible.some(image => !image.src && !image.srcM && !image.srcS && !image.srcL)) {
      throw new Error('Theme contains a public image without an image source');
    }
    row.passed = true;
  } catch (error) { row.passed = false; row.error = error.message; }
  rows.push(row);
}
// Audit all gallery records, including galleries no theme currently lists as a source.
const crossings = [];
let auditedGalleryFiles = 0;
const bySlug = new Map(themes.map(theme => [theme.slug, theme]));
async function auditMemberships(directory) {
  for (const entry of await fs.readdir(directory, {withFileTypes: true})) {
    const dataset = directory + '/' + entry.name;
    if (entry.isDirectory()) { await auditMemberships(dataset); continue; }
    if (!entry.name.endsWith('.mjs') || !/export const galleryData\s*=/.test(await fs.readFile(dataset, 'utf8'))) continue;
    const {galleryData} = await import(new URL('../' + dataset, import.meta.url));
    auditedGalleryFiles++;
    for (const image of galleryData) for (const slug of Object.keys(image.themes || {})) {
      const theme = bySlug.get(slug);
      if (theme && !getThemeDatasets(theme).includes(dataset)) crossings.push({dataset, imageId: image.id, slug, home: theme.dataset});
    }
  }
}
await auditMemberships('src/data/Galleries');
await auditMemberships('src/data/Other');
const report = { checkedAt: new Date().toISOString(), passed: rows.every(row => row.passed) && !crossings.length,
  auditedGalleryFiles, currentThemes: themes.length, galleryOnlyThemes: themes.filter(theme => theme.scope === 'gallery').length,
  crossings, themes: rows };
const output = process.argv.indexOf('--report');
if (output !== -1 && process.argv[output + 1]) await fs.writeFile(process.argv[output + 1], JSON.stringify(report, null, 2) + '\n');
for (const row of rows) console.log(`${row.passed ? 'PASS' : 'FAIL'} ${row.name}: ${row.visible ?? 0} public images${row.error ? ` — ${row.error}` : ''}`);
console.log(`Audited ${auditedGalleryFiles} gallery files; ${crossings.length} cross-gallery memberships for current themes.`);
if (!report.passed) process.exitCode = 1;
