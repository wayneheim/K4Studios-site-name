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
    if (visible.some(image => !image.src && !image.srcM && !image.srcS && !image.srcL)) {
      throw new Error('Theme contains a public image without an image source');
    }
    row.passed = true;
  } catch (error) { row.passed = false; row.error = error.message; }
  rows.push(row);
}
const report = { checkedAt: new Date().toISOString(), passed: rows.every(row => row.passed), themes: rows };
const output = process.argv.indexOf('--report');
if (output !== -1 && process.argv[output + 1]) await fs.writeFile(process.argv[output + 1], JSON.stringify(report, null, 2) + '\n');
for (const row of rows) console.log(`${row.passed ? 'PASS' : 'FAIL'} ${row.name}: ${row.visible ?? 0} public images${row.error ? ` — ${row.error}` : ''}`);
if (!report.passed) process.exitCode = 1;
