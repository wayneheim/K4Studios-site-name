// Generates src/data/sitemap.ts by scanning local Astro pages AND their connected gallery data files
// Usage: node scripts/generate-sitemap-data.mjs

import { writeFile, mkdir, readdir, stat, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createPageSpecificSourceResolver, isExcludedSitemapSource } from './lib/page-specific-sitemap-sources.mjs';
import { createFileTimestampReader } from './lib/sitemap-file-timestamps.mjs';
import { applyPublishedLastmodFloor } from './lib/sitemap-lastmod-floors.mjs';
import { expeditionSitemapRoutes } from './lib/expedition-sitemap-routes.mjs';
import {getSharedMerchantCatalog,sharedMerchantEnabled,excludedMerchantPath} from '../src/data/commerce/sharedCatalog.server.js';
import {canonicalArtworkSitemapLink} from '../src/utils/merchantCanonical.server.js';
import {removeGuestNativeNarrativeImageEntries} from './lib/native-narrative-image-sitemaps.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SITE_URL = 'https://www.k4studios.com';
const PAGES_DIR = path.resolve(__dirname, '..', 'src', 'pages');
const REPO_ROOT = path.resolve(__dirname, '..');
const { values: options } = parseArgs({ options: {
  'output-root': { type: 'string' }, 'lastmod-report': { type: 'string' },
} });
const OUTPUT_ROOT = options['output-root'] ? path.resolve(options['output-root']) : REPO_ROOT;
const lastmodSources = new Map();
const fileTimestampMethods = new Map();
let contentModuleServer;
const contentModules = new Map();
async function loadContentModule(modulePath) {
  if (!contentModuleServer) {
    const { createServer } = await import('vite');
    contentModuleServer = await createServer({ configFile: false, root: REPO_ROOT,
      appType: 'custom', server: { middlewareMode: true, watch: null },
      resolve: { alias: { '@': path.join(REPO_ROOT, 'src') } }, optimizeDeps: { noDiscovery: true } });
  }
  if (!contentModules.has(modulePath)) contentModules.set(modulePath, contentModuleServer.ssrLoadModule(modulePath));
  return contentModules.get(modulePath);
}
const MASTER_GALLERY_DATA_FILE = path.resolve(__dirname, '..', 'src', 'data', 'galleryMaps', 'MasterGalleryData.mjs');
const DOORWAY_REGISTRY_FILE = path.resolve(__dirname, '..', 'src', 'data', 'doorway', 'doorwayPages.ts');
const COMMERCIAL_INTENT_DOORWAY_FILE = path.resolve(__dirname, '..', 'src', 'data', 'doorway', 'commercialIntentPages.ts');
const SITE_NAV_FILE = path.resolve(__dirname, '..', 'src', 'data', 'siteNav.js');
const VIDEO_REGISTRY_FILE = path.resolve(__dirname, '..', 'src', 'data', 'videos', 'videoRegistry.ts');
const EXPEDITIONS_REGISTRY_FILE = path.resolve(__dirname, '..', 'src', 'data', 'Other', 'Expeditions', 'registry.json');
const DYNAMIC_ALL_ROUTE_FILE = path.resolve(__dirname, '..', 'src', 'pages', '[...gallery]', 'all.astro');

const GHOST_IMAGE_ID = 'i-k4studios';
const IMAGE_ID_REGEX = /^i-[A-Za-z0-9]+$/;
function isHiddenImage(img) {
  const visibility = String(img?.visibility ?? '').trim().toLowerCase();
  return visibility !== 'show' && visibility !== 'normal';
}

function isGhostImageId(id) {
  return String(id || '').trim().toLowerCase() === GHOST_IMAGE_ID;
}

const timestampForFile = createFileTimestampReader(REPO_ROOT);
async function getFileLastmodIso(file) {
  const info = await timestampForFile(file);
  fileTimestampMethods.set(file, info.timestampMethod);
  return info.timestamp;
}

const pageSources = createPageSpecificSourceResolver({ repoRoot: REPO_ROOT,
  resolveGalleryDataset: resolveGalleryDataFile, loadModule: loadContentModule });
async function getPageLastmod(urlPath, routeFile, galleryFile) {
  const sources = await pageSources(routeFile, urlPath);
  if (galleryFile && !sources.some(source => source.file === galleryFile)) sources.push({ file: galleryFile, kind: 'gallery-dataset' });
  if (!sources.length) throw new Error(`No eligible page-specific source for ${urlPath}`);
  let newest;
  for (const source of sources) {
    const relative = path.relative(REPO_ROOT, source.file).replaceAll('\\', '/');
    if (isExcludedSitemapSource(relative)) throw new Error(`Excluded lastmod source for ${urlPath}: ${relative}`);
    source.timestamp = await getFileLastmodIso(source.file);
    source.timestampMethod = fileTimestampMethods.get(source.file);
    if (!Number.isFinite(Date.parse(source.timestamp))) throw new Error(`Invalid lastmod for ${source.file}`);
    if (!newest || Date.parse(source.timestamp) > Date.parse(newest.timestamp)) newest = source;
  }
  const attribution = applyPublishedLastmodFloor(urlPath, { lastmod: newest.timestamp,
    contributingFile: path.relative(REPO_ROOT, newest.file).replaceAll('\\', '/'),
    sources: sources.map(source => ({ ...source, file: path.relative(REPO_ROOT, source.file).replaceAll('\\', '/') })) });
  lastmodSources.set(SITE_URL + urlPath, attribution);
  return attribution.lastmod;
}

async function pathExists(absoluteFilePath) {
  try {
    await stat(absoluteFilePath);
    return true;
  } catch {
    return false;
  }
}

async function resolveGalleryDataFile(galleryHref) {
  const normalizedHref = String(galleryHref || '').replace(/^\/+/, '');
  const basePath = path.resolve(__dirname, '..', 'src', 'data', normalizedHref);
  const lastSegment = normalizedHref.split('/').filter(Boolean).pop();
  const candidates = [
    `${basePath}.mjs`,
    path.join(basePath, 'Gallery.mjs'),
    lastSegment ? path.join(basePath, `${lastSegment}.mjs`) : null,
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (await pathExists(candidate)) return candidate;
  }

  return null;
}

// Paths to exclude from sitemap (for static pages)
const EXCLUDE_PATTERNS = [
  /^\/api\//,
  /^\/admin\//,
  /^\/_/,           // Internal Astro files
  /\/\[.*\]/,       // Dynamic routes with brackets (we handle these separately)
  /\.xml$/,         // XML endpoints like sitemap.xml
  /\.json$/,        // JSON endpoints
  /\.js$/,          // JS endpoints
  /^\/404/,
  /^\/500/,
  /^\/Galleries\/lightbox(?:\/|$)/i,
  /^\/Other\/Print-Options\/?$/i,
  /^\/Other\/Narrative-Vacuum-F\/?$/i,
  /^\/Other\/Stories\/?$/i,
  /^\/Other\/Stories(?:\/|$)/i,
  // Exclude test/draft pages
  /^\/Galleries\/Painterly-Fine-Art-Photography\/Facing-History\/Wild-West\/Western-Narratives\/Color\/all-test\/?$/i,
  /\/Builder-Test/i,
  /\/Test-Show/i,
  /\/Test-show/i,
  /\/demo-show/i,
  /\/Template\//i,
  /^\/Other\/Expeditions\/echoes-api-test\/?$/i,
  /^\/Other\/Historical-Reenactment-Photography\/?$/,
  /^\/Galleries\/Painterly-Fine-Art-Photography\/Facing-History\/Western-Cowboy-Portraits\/NA-Color(?:\/|$)/,
  /^\/Galleries\/Painterly-Fine-Art-Photography\/Facing-History\/Western-Cowboy-Portraits\/NA-Black-White(?:\/|$)/,
  /^\/Galleries\/Fine-Art-Photography\/Transportation\/Trains-Black-White(?:\/|$)/,
  /(?:^|\/)[^/]*archiv(?:e|ed)[^/]*(?:\/|$)/i,
  /backup$/i,
  /copy$/i,
];

async function loadDynamicExpeditionRoutes() {
  try {
    const registry = JSON.parse(await readFile(EXPEDITIONS_REGISTRY_FILE, 'utf8'));
    // Registry enumerates URLs; the final pass attributes page-specific dates.
    return expeditionSitemapRoutes(registry,SITE_URL);
  } catch (error) {
    console.error('Error loading Expedition routes:', error.message);
    return [];
  }
}

// Priority rules based on path depth and type
function getPriority(urlPath) {
  if (urlPath === '/') return 1.0;
  
  // ✅ HIGH PRIORITY: Definition articles (authority/topical pages)
  if (urlPath.startsWith('/Blog/what-is-')) return 0.9;
  
  // ✅ HIGH PRIORITY: Subject hub pages
  if (urlPath === '/Western-Fine-Art-Photography') return 0.9;
  if (urlPath === '/Cowboy-Fine-Art-Photography') return 0.9;
  if (urlPath === '/Painterly-Western-Photography') return 0.9;
  if (urlPath === '/wayne-heim-western-fine-art-photography') return 0.9;
  
  if (urlPath === '/Other/One-Image-Movie') return 0.9;
  if (urlPath === '/Other/Show') return 0.9;
  if (urlPath.startsWith('/Galleries/Painterly-Fine-Art-Photography')) return 0.8;
  if (urlPath.startsWith('/Other/Show/')) return 0.7;
  if (urlPath.startsWith('/Galleries/')) return 0.6;
  if (urlPath.startsWith('/Other/')) return 0.6;
  
  const depth = urlPath.split('/').filter(Boolean).length;
  if (depth === 1) return 0.8;
  if (depth === 2) return 0.7;
  if (depth === 3) return 0.6;
  return 0.5;
}

// Change frequency hints based on content type
function getChangeFreq(urlPath) {
  if (urlPath === '/') return 'weekly';
  if (urlPath === '/Other/Show') return 'weekly';
  if (urlPath.startsWith('/Other/Show/')) return 'monthly';
  if (urlPath === '/Other/One-Image-Movie') return 'monthly';
  if (urlPath.startsWith('/Galleries/')) return 'monthly';
  if (urlPath === '/Contact') return 'yearly';
  return 'monthly';
}

async function walkDir(dir, baseDir = dir) {
  const entries = [];
  const items = await readdir(dir, { withFileTypes: true });
  
  for (const item of items) {
    const fullPath = path.join(dir, item.name);
    
    if (item.isDirectory()) {
      // Recurse into subdirectories
      const subEntries = await walkDir(fullPath, baseDir);
      entries.push(...subEntries);
    } else if (item.isFile() && item.name.endsWith('.astro')) {
      // Convert file path to URL path
      let relativePath = path.relative(baseDir, fullPath);
      
      // Convert backslashes to forward slashes (Windows)
      relativePath = relativePath.replace(/\\/g, '/');
      
      // Remove .astro extension
      relativePath = relativePath.replace(/\.astro$/, '');
      
      // Handle index files
      if (relativePath.endsWith('/index')) {
        relativePath = relativePath.slice(0, -6); // Remove '/index'
      } else if (relativePath === 'index') {
        relativePath = '';
      }
      
      // Build URL path
      const urlPath = '/' + relativePath;
      
      // Check exclusions
      const shouldExclude = EXCLUDE_PATTERNS.some(pattern => pattern.test(urlPath));
      if (shouldExclude) continue;
      
      const lastmod = await getPageLastmod(urlPath, fullPath);
      
      entries.push({
        loc: SITE_URL + urlPath,
        lastmod,
        changefreq: getChangeFreq(urlPath),
        priority: getPriority(urlPath),
      });
    }
  }
  
  return entries;
}

// Build dynamic image pages from MasterGalleryData.
// MasterGalleryData keys are canonical gallery hrefs sourced from siteNav.
async function loadDynamicRoutes() {
  const entries = [];

  try {
    console.log('Loading dynamic routes from MasterGalleryData (siteNav-keyed)...');

    const masterMod = await import(pathToFileURL(MASTER_GALLERY_DATA_FILE).href);
    const galleryDataMap = masterMod?.galleryDataMap;

    if (!galleryDataMap || typeof galleryDataMap !== 'object') {
      console.warn('  Warning: galleryDataMap missing in MasterGalleryData.mjs');
      return entries;
    }

    for (const [rawHref, images] of Object.entries(galleryDataMap)) {
      const href = String(rawHref || '').trim();
      if (!href.startsWith('/')) continue;
      if (!Array.isArray(images) || images.length === 0) continue;

      const imageIds = Array.from(
        new Set(
          images
            .filter((img) => img && typeof img.id === 'string')
            .filter((img) => !isGhostImageId(img.id))
            .filter((img) => !isHiddenImage(img))
            .map((img) => String(img.id).trim())
            .filter((id) => IMAGE_ID_REGEX.test(id))
        )
      );

      if (imageIds.length === 0) continue;
      const dataset = await resolveGalleryDataFile(href);
      if (!dataset) throw new Error(`No gallery dataset for ${href}`);
      const galleryLastmod = await getFileLastmodIso(dataset);

      for (const imageId of imageIds) {
        const urlPath = `${href}/${imageId}`;
        entries.push({
          loc: SITE_URL + urlPath,
          lastmod: galleryLastmod,
          changefreq: 'monthly',
          priority: getPriority(href),
        });
      }
    }

    console.log(`Generated ${entries.length} dynamic route entries from MasterGalleryData`);
  } catch (err) {
    console.error('Error loading dynamic routes:', err.message);
    console.error(err.stack);
  }

  return entries;
}

async function loadActiveDoorwayRoutes() {
  const entries = [];

  try {
    const source = await readFile(DOORWAY_REGISTRY_FILE, 'utf8');
    const lastmod = undefined;

    // Match entries where `active: true` and capture the corresponding slug.
    const activeSlugRegex = /active:\s*true[\s\S]{0,160}?slug:\s*['\"]([^'\"]+)['\"]/g;
    const slugs = new Set();
    let match;

    while ((match = activeSlugRegex.exec(source)) !== null) {
      const slug = String(match[1] || '').trim();
      if (slug) slugs.add(slug);
    }

    for (const slug of slugs) {
      const urlPath = `/${slug}`;
      entries.push({
        loc: SITE_URL + urlPath,
        lastmod,
        changefreq: 'monthly',
        priority: getPriority(urlPath),
      });
    }

    console.log(`Generated ${entries.length} active doorway route entries`);
  } catch (err) {
    console.error('Error loading active doorway routes:', err.message);
    console.error(err.stack);
  }

  return entries;
}

async function loadCommercialIntentDoorwayRoutes() {
  const entries = [];

  try {
    const source = await readFile(COMMERCIAL_INTENT_DOORWAY_FILE, 'utf8');
    const lastmod = undefined;

    const pagePathRegex = /pagePath:\s*['"]([^'"]+)['"]/g;
    const paths = new Set();
    let match;

    while ((match = pagePathRegex.exec(source)) !== null) {
      const urlPath = String(match[1] || '').trim().replace(/\/+$/, '');
      if (urlPath.startsWith('/')) paths.add(urlPath || '/');
    }

    for (const urlPath of paths) {
      entries.push({
        loc: SITE_URL + urlPath,
        lastmod,
        changefreq: getChangeFreq(urlPath),
        priority: getPriority(urlPath),
      });
    }

    console.log(`Generated ${entries.length} commercial intent doorway route entries`);
  } catch (err) {
    console.error('Error loading commercial intent doorway routes:', err.message);
    console.error(err.stack);
  }

  return entries;
}

async function loadVideoDetailRoutes() {
  const entries = [];

  try {
    const source = await readFile(VIDEO_REGISTRY_FILE, 'utf8');
    const lastmod = undefined;

    const dedicatedVideoRegex = /\{\s*slug:\s*['"]([^'"]+)['"][\s\S]*?hasDedicatedPage:\s*true[\s\S]*?\}/g;
    const slugs = new Set();
    let match;

    while ((match = dedicatedVideoRegex.exec(source)) !== null) {
      const slug = String(match[1] || '').trim();
      if (slug) slugs.add(slug);
    }

    for (const slug of slugs) {
      const urlPath = `/Videos/${slug}`;
      entries.push({
        loc: SITE_URL + urlPath,
        lastmod,
        changefreq: 'monthly',
        priority: getPriority(urlPath),
      });
    }

    console.log(`Generated ${entries.length} video detail route entries`);
  } catch (err) {
    console.error('Error loading video detail routes:', err.message);
    console.error(err.stack);
  }

  return entries;
}

async function loadDynamicAllCollectionRoutes() {
  const entries = [];

  try {
    const siteNavMod = await import(pathToFileURL(SITE_NAV_FILE).href);
    const navTree = siteNavMod?.siteNav;

    if (!Array.isArray(navTree)) {
      console.warn('  Warning: siteNav missing in siteNav.js');
      return entries;
    }

    function extractGallerySources(items) {
      const results = [];
      for (const item of items || []) {
        if (!item?.hidden && item?.type === 'gallery-source' && typeof item.href === 'string') {
          results.push(item.href);
        }
        if (Array.isArray(item?.children) && item.children.length) {
          results.push(...extractGallerySources(item.children));
        }
      }
      return results;
    }

    const galleryHrefs = Array.from(new Set(extractGallerySources(navTree)));

    for (const href of galleryHrefs) {
      const normalizedHref = String(href || '').trim();
      if (!normalizedHref.startsWith('/')) continue;

      const urlPath = `${normalizedHref}/all`;
      const dataFilePath = await resolveGalleryDataFile(normalizedHref);
      const dedicatedRoute = path.join(PAGES_DIR, normalizedHref.replace(/^\//, ''), 'all.astro');
      const routeFile = await pathExists(dedicatedRoute) ? dedicatedRoute : DYNAMIC_ALL_ROUTE_FILE;
      const lastmod = await getPageLastmod(urlPath, routeFile, dataFilePath);
      entries.push({
        loc: SITE_URL + urlPath,
        lastmod,
        changefreq: 'monthly',
        priority: Math.max(0.5, getPriority(normalizedHref) - 0.1),
      });
    }

    console.log(`Generated ${entries.length} dynamic /all collection route entries`);
  } catch (err) {
    console.error('Error loading dynamic /all collection routes:', err.message);
    console.error(err.stack);
  }

  return entries;
}

async function main() {
  // A broken Git invocation must not silently turn checkout mtimes into dates.
  execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  console.log('Scanning pages directory:', PAGES_DIR);
  
  // Get static page entries
  let staticEntries = await walkDir(PAGES_DIR);
  console.log(`Found ${staticEntries.length} static page entries`);
  
  // Get dynamic route entries from MasterGalleryData
  const dynamicEntries = await loadDynamicRoutes();

  // Get dynamic /all collection pages from siteNav gallery-source entries
  const dynamicAllEntries = await loadDynamicAllCollectionRoutes();

  // Get active doorway pages from the doorway registry
  const doorwayEntries = await loadActiveDoorwayRoutes();

  // Get commercial intent doorway pages from their registry
  const commercialDoorwayEntries = await loadCommercialIntentDoorwayRoutes();

  // Get dedicated video detail pages from the video registry
  const videoEntries = await loadVideoDetailRoutes();

  // Get live SmugMug-backed Expedition detail pages from their registry
  const expeditionEntries = await loadDynamicExpeditionRoutes();
  
  // Combine and deduplicate
  const allEntries = [...commercialDoorwayEntries, ...staticEntries, ...dynamicEntries, ...dynamicAllEntries, ...doorwayEntries, ...videoEntries, ...expeditionEntries];
  const merchantCatalog=sharedMerchantEnabled()?getSharedMerchantCatalog():null;
  const canonicalEntries=allEntries.filter(entry=>{
    if(!merchantCatalog)return true;
    const url=new URL(entry.loc),match=url.pathname.match(/\/(i-[A-Za-z0-9]+)$/);
    if(!match||excludedMerchantPath(url.pathname))return true;
    const group=merchantCatalog.byImageId.get(match[1]);
    return !group||entry.loc===group.canonicalUrl;
  });
  const dedupedEntries = Array.from(new Map(canonicalEntries.map((entry) => [entry.loc, entry])).values());
  
  // Sort for stable output (by URL)
  dedupedEntries.sort((a, b) => a.loc.localeCompare(b.loc));

  // URL registries and the master map enumerate routes only, never dates.
  for (const entry of dedupedEntries) {
    const urlPath = new URL(entry.loc).pathname;
    if (/\/i-[A-Za-z0-9]+$/.test(urlPath)) continue;
    if (!lastmodSources.has(entry.loc)) {
      const routeFile = urlPath.startsWith('/Videos/')
        ? path.join(PAGES_DIR, 'Videos', '[slug].astro')
        : urlPath.startsWith('/Other/Expeditions/')
          ? path.join(PAGES_DIR, 'Other', 'Expeditions', '[slug].astro')
          : null;
      if (!routeFile) throw new Error(`Missing page attribution for ${urlPath}`);
      await getPageLastmod(urlPath, routeFile);
    }
    entry.lastmod = lastmodSources.get(entry.loc).lastmod;
  }
  
  const outDir = path.join(OUTPUT_ROOT, 'src', 'data');
  await mkdir(outDir, { recursive: true });
  const outFile = path.join(outDir, 'sitemap.ts');

  const timestamp = new Date().toISOString();
  const content = `// AUTO-GENERATED FILE. Do not edit manually.
// Generated by scripts/generate-sitemap-data.mjs at ${timestamp}
// Scanned from local src/pages directory + MasterGalleryData dynamic routes

export type SitemapEntry = {
  loc: string;
  lastmod?: string;
  changefreq?: string;
  priority?: number;
};

export const sitemap: SitemapEntry[] = ${JSON.stringify(dedupedEntries, null, 2)};
`;

  await writeFile(outFile, content, 'utf8');
  console.log(`Wrote ${dedupedEntries.length} entries to ${path.relative(path.resolve(__dirname, '..'), outFile)}`);
  console.log(`  - ${staticEntries.length} static pages`);
  console.log(`  - ${dynamicEntries.length} dynamic gallery pages`);
  console.log(`  - ${dynamicAllEntries.length} dynamic collection pages`);
  console.log(`  - ${doorwayEntries.length} active doorway pages`);
  console.log(`  - ${commercialDoorwayEntries.length} commercial intent doorway pages`);
  console.log(`  - ${videoEntries.length} video detail pages`);
  console.log(`  - ${expeditionEntries.length} Expedition detail pages`);

  // Also emit a static public/sitemap.xml so `/sitemap.xml` works even when deploying
  // prebuilt artifacts without SSR/function bundles.
  const xmlEscape = (value) => String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

  const BLOG_PATH_RE = /^https?:\/\/www\.k4studios\.com\/Blog(?:$|\/)/i;
  const IMAGE_DETAIL_PATH_RE = /\/i-[A-Za-z0-9]+$/;
  const ARCHIVE_PAGE_PATH_RE = /(?:^|\/)[^/]*archiv(?:e|ed)[^/]*(?:\/|$)/i;
  const standardEntries = dedupedEntries.filter((entry) => {
    const loc = String(entry.loc || '');
    return !BLOG_PATH_RE.test(loc) && !IMAGE_DETAIL_PATH_RE.test(loc) && !ARCHIVE_PAGE_PATH_RE.test(loc);
  });

  const urlsXml = standardEntries.map((entry) => {
    const loc = `<loc>${xmlEscape(entry.loc)}</loc>`;
    const lastmod = entry.lastmod ? `<lastmod>${xmlEscape(entry.lastmod)}</lastmod>` : '';
    const changefreq = entry.changefreq ? `<changefreq>${xmlEscape(entry.changefreq)}</changefreq>` : '';
    const priority = typeof entry.priority === 'number' ? `<priority>${entry.priority.toFixed(1)}</priority>` : '';
    return `  <url>\n    ${loc}\n    ${lastmod}\n    ${changefreq}\n    ${priority}\n  </url>`
      .replace(/\n\s*\n/g, '\n');
  }).join('\n');

  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>\n`;

  const publicDir = path.join(OUTPUT_ROOT, 'public');
  await mkdir(publicDir, { recursive: true });
  const publicSitemapPath = path.join(publicDir, 'sitemap.xml');
  await writeFile(publicSitemapPath, sitemapXml, 'utf8');
  console.log(`Wrote static sitemap XML to ${path.relative(path.resolve(__dirname, '..'), publicSitemapPath)}`);

  // ── Blog sitemap ──────────────────────────────────────────────────────
  const blogEntries = dedupedEntries.filter((e) => BLOG_PATH_RE.test(String(e.loc || '')));

  const blogUrlsXml = blogEntries.map((entry) => {
    const loc = `<loc>${xmlEscape(entry.loc)}</loc>`;
    const lastmod = entry.lastmod ? `<lastmod>${xmlEscape(entry.lastmod)}</lastmod>` : '';
    const changefreq = entry.changefreq ? `<changefreq>${xmlEscape(entry.changefreq)}</changefreq>` : '';
    const priority = typeof entry.priority === 'number' ? `<priority>${entry.priority.toFixed(1)}</priority>` : '';
    return `  <url>\n    ${loc}\n    ${lastmod}\n    ${changefreq}\n    ${priority}\n  </url>`
      .replace(/\n\s*\n/g, '\n');
  }).join('\n');

  const blogSitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${blogUrlsXml}\n</urlset>\n`;

  const blogSitemapPath = path.join(publicDir, 'blog-sitemap.xml');
  await writeFile(blogSitemapPath, blogSitemapXml, 'utf8');
  console.log(`Wrote static blog sitemap XML (${blogEntries.length} entries) to ${path.relative(path.resolve(__dirname, '..'), blogSitemapPath)}`);

  // ── Master sitemap index ──────────────────────────────────────────────
  // Enumerate all image-sitemap-*.xml files in public/ (exclude the index itself)
  const childSitemaps = [
    'sitemap.xml',
    'blog-sitemap.xml',
    'product-sitemap.xml',
    'image-sitemap-index.xml',
  ];

  const sitemapIndexEntries = [];
  for (const file of childSitemaps) {
    const childPath = path.join(publicDir, file);
    let childLastmod = timestamp;
    try {
      childLastmod = (await stat(childPath)).mtime.toISOString();
    } catch {
      childLastmod = timestamp;
    }

    sitemapIndexEntries.push(
      `  <sitemap>\n    <loc>${SITE_URL}/${file}</loc>\n    <lastmod>${childLastmod}</lastmod>\n  </sitemap>`
    );
  }

  const sitemapIndexXml = `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapIndexEntries.join('\n')}\n</sitemapindex>\n`;

  const sitemapIndexPath = path.join(publicDir, 'sitemap-index.xml');
  await writeFile(sitemapIndexPath, sitemapIndexXml, 'utf8');
  // Include previously published supplemental image sitemaps copied from
  // public/. Their <loc> policy must already be correct before Astro copies
  // the files; image:loc delivery URLs and Expedition/archive entries stay intact.
  if(sharedMerchantEnabled())for(const filename of (await readdir(publicDir)).filter(name=>/sitemap.*\.xml$/.test(name))) {
    const file=path.join(publicDir,filename),original=await readFile(file,'utf8');
    const canonicalized=original.replace(/<loc>([^<]+)<\/loc>/g,(match,value)=>{
      const url=value.replaceAll('&amp;','&'),target=canonicalArtworkSitemapLink(url);
      return target===url?match:'<loc>'+target.replaceAll('&','&amp;')+'</loc>';
    });
    const normalized=removeGuestNativeNarrativeImageEntries(canonicalized,filename);
    if(normalized!==original)await writeFile(file,normalized,'utf8');
  }
  console.log(`Wrote master sitemap index (${childSitemaps.length} sitemaps) to ${path.relative(path.resolve(__dirname, '..'), sitemapIndexPath)}`);
  {
    const target = options['lastmod-report'] ? path.resolve(options['lastmod-report']) : path.join(OUTPUT_ROOT, '.netlify', 'sitemap-attribution.json');
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, JSON.stringify({ entries: Object.fromEntries(lastmodSources),
      excluded: ['src/pages/[...gallery]/all.astro', 'Shared layouts/components/helpers',
        'Generated lookups/maps/indexes/assignments', 'Global registries'],
      rule: 'Newest page-specific file timestamp; git committer time if clean, mtime if uncommitted or without Git history' }, null, 2) + '\n');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
}).finally(async () => { if (contentModuleServer) await contentModuleServer.close(); });
