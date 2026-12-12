/**
 * Build-time script to generate carousel image pools for the homepage.
 * 
 * This script walks the gallery structure defined in siteNav.ts, reads all
 * .mjs gallery files, and generates a static JSON file with image pools.
 * 
 * The pools sample public 4- and 5-star images without preferring gallery order.
 * Keep at most 500 entries, including up to 100 Western images. HomeCarousel
 * makes a fresh random selection from these lists in the browser on each visit.
 * 
 * Usage: node scripts/generate-carousel-pools.cjs
 * Output: public/carouselPools.json
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WESTERN_POOL_LIMIT = 100;
const OTHER_POOL_LIMIT = 50;
const OPENING_OVERRIDE = {
  id: 'i-9BhX2Lj',
  galleryHref: '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color',
};
let nativeImageIds = new Set();
let nativeThemeSlugs = new Set();

function sampleImages(images, limit) {
  const shuffled = [...images];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  return shuffled.slice(0, limit);
}

// Hero image IDs that are always available (pre-optimized .webp versions)
const HERO_IDS = ['i-ncFcHDM', 'i-KtmPcCf', 'i-rqk5Kdk'];
const HERO_WEBP_SRCS = {
  'i-ncFcHDM': '/images/i-ncFcHDM.webp',
  'i-KtmPcCf': '/images/i-KtmPcCf.webp',
  'i-rqk5Kdk': '/images/i-rqk5Kdk.webp'
};

function isPublicVisibleImage(img) {
  if (!img || img.id === 'i-k4studios') return false;
  const visibility = String(img.visibility ?? '').trim().toLowerCase();
  return (visibility === 'show' || visibility === 'normal') && img.show !== false && img.hidden !== true;
}

const WESTERN_POOL_PATHS = [
  '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits',
  '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West'
];

const WESTERN_HREF_PRIORITY = [
  '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits',
  '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives',
  '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Native-Americans'
];

const imageIdMapPath = path.join(__dirname, '..', 'public', 'imageIdMap.json');
const imageIdMap = fs.existsSync(imageIdMapPath)
  ? JSON.parse(fs.readFileSync(imageIdMapPath, 'utf-8'))
  : {};

/**
 * Parse siteNav.ts and extract the siteNav array
 */
function parseSiteNav() {
  const siteNavPath = path.join(__dirname, '..', 'src', 'data', 'siteNav.ts');
  const content = fs.readFileSync(siteNavPath, 'utf-8');
  
  // Extract the array after "export const siteNav = "
  const match = content.match(/export\s+const\s+siteNav\s*=\s*(\[[\s\S]*)/);
  if (!match) throw new Error('Could not parse siteNav.ts');
  
  // Find the end of the array (matching bracket)
  let depth = 0;
  let endIdx = 0;
  for (let i = 0; i < match[1].length; i++) {
    if (match[1][i] === '[') depth++;
    if (match[1][i] === ']') depth--;
    if (depth === 0) {
      endIdx = i + 1;
      break;
    }
  }
  
  const arrayStr = match[1].slice(0, endIdx);
  const sandbox = {};
  vm.createContext(sandbox);
  return vm.runInContext(`(${arrayStr})`, sandbox);
}

/**
 * Recursively find all gallery-source nodes under a given path
 */
function findGallerySourcesUnderPath(nodes, targetPath) {
  const sources = [];
  
  function walk(node) {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    
    // If this is a gallery-source and its href starts with the target path
    if (node.type === 'gallery-source' && node.href && node.href.startsWith(targetPath)) {
      sources.push(node);
    }
    
    // Always recurse into children
    if (node.children) {
      walk(node.children);
    }
  }
  
  walk(nodes);
  return sources;
}

/**
 * Find gallery sources matching specific collection paths
 */
function findGallerySourcesByCollection(siteNav, collectionPaths) {
  const sources = [];
  
  for (const collPath of collectionPaths) {
    const found = findGallerySourcesUnderPath(siteNav, collPath);
    sources.push(...found);
  }
  
  return sources;
}

/**
 * Read a .mjs file and extract galleryData
 */
function readGalleryMjs(filePath) {
  if (!fs.existsSync(filePath)) {
    console.warn(`    File not found: ${path.basename(filePath)}`);
    return [];
  }
  
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    
    // Parse the galleryData export
    const match = content.match(/export\s+const\s+galleryData\s*=\s*(\[[\s\S]*?\]);/);
    if (!match) {
      console.warn(`    No galleryData in: ${path.basename(filePath)}`);
      return [];
    }
    
    const sandbox = {};
    vm.createContext(sandbox);
    return vm.runInContext(`(${match[1]})`, sandbox);
  } catch (err) {
    console.error(`    Error reading ${path.basename(filePath)}: ${err.message}`);
    return [];
  }
}

/**
 * Convert gallery href to file path (like getSideImages does)
 */
function hrefToFilePath(href) {
  const direct = path.join(__dirname, '..', 'src', 'data', href + '.mjs');
  if (fs.existsSync(direct)) return direct;
  // Theme galleries keep their dataset inside a folder of the same name.
  return path.join(__dirname, '..', 'src', 'data', href, path.posix.basename(href) + '.mjs');
}

function isWesternGalleryHref(href) {
  return typeof href === 'string' && WESTERN_POOL_PATHS.some(prefix => href.startsWith(prefix));
}

function getMappedGalleryHrefs(imageId) {
  const hrefs = imageIdMap[imageId];
  return Array.isArray(hrefs) ? hrefs.filter(Boolean) : [];
}

function pickPreferredWesternHref(hrefs) {
  for (const preferredPrefix of WESTERN_HREF_PRIORITY) {
    const match = hrefs.find(href => href.startsWith(preferredPrefix));
    if (match) return match;
  }

  return hrefs[0] || null;
}

function resolveGalleryHref(imageId, sourceGalleryHref) {
  const mappedHrefs = getMappedGalleryHrefs(imageId);

  if (mappedHrefs.length === 0 || mappedHrefs.includes(sourceGalleryHref)) {
    return sourceGalleryHref;
  }

  if (isWesternGalleryHref(sourceGalleryHref) || mappedHrefs.some(isWesternGalleryHref)) {
    return pickPreferredWesternHref(mappedHrefs) || sourceGalleryHref;
  }

  return mappedHrefs[0] || sourceGalleryHref;
}

/**
 * Normalize an image for carousel use
 * IMPORTANT: Uses proxy URLs, never raw SmugMug URLs
 */
function normalizeImage(img, galleryHref) {
  // Keep the full gallery path including database name (Color, Black-White, etc.)
  const resolvedGalleryHref = resolveGalleryHref(img.id, galleryHref);

  return {
    id: img.id,
    title: img.title || '',
    galleryPath: resolvedGalleryHref,
    // HomeCarousel derives its display URLs from id, title and galleryPath.
    // Preserve the authored text used in alt attributes and ImageObject captions.
    alt: img.alt || img.title || '',
    description: img.description || '',
    width: img.width || 0,
    height: img.height || 0,
    rating: Number(img.rating) || 0,
    ...(isWesternGalleryHref(resolvedGalleryHref) ? {
      subject: nativeImageIds.has(img.id) || Object.keys(img.themes || {}).some(slug => nativeThemeSlugs.has(slug)) ? 'native' : 'cowboy'
    } : {}),
    href: `${resolvedGalleryHref}/${img.id}`
  };
}

/**
 * Gather all eligible candidates before sampling, so late-gallery images and
 * 4-star images have the same chance as early-gallery images and 5-star images.
 */
function buildPool(sources, excludeIds = new Set()) {
  const pool = [];
  const usedIds = new Set(excludeIds);
  
  // Filter out Archive galleries - they shouldn't appear in carousels
  const filteredSources = sources.filter(source => !source.href.startsWith('/Other/Archive'));
  
  for (const source of filteredSources) {
    const filePath = hrefToFilePath(source.href);
    for (const img of readGalleryMjs(filePath)) {
      if (!isPublicVisibleImage(img) || ![4, 5].includes(Number(img.rating)) || usedIds.has(img.id)) continue;
      usedIds.add(img.id);
      pool.push(normalizeImage(img, source.href));
    }
  }
  
  return pool;
}

/**
 * Main function
 */
async function main() {
  console.log('🎠 Generating carousel pools...\n');
  
  // Parse siteNav
  console.log('Parsing siteNav.ts...');
  const siteNav = parseSiteNav();
  console.log('  ✓ Parsed successfully\n');
  nativeImageIds = new Set(findGallerySourcesByCollection(siteNav, [WESTERN_POOL_PATHS[1] + '/Native-Americans'])
    .flatMap(source => readGalleryMjs(hrefToFilePath(source.href)).filter(isPublicVisibleImage).map(image => image.id)));
  const {themes} = await import('../src/data/themes/themes.mjs');
  nativeThemeSlugs = new Set(themes.filter(theme => theme.name === 'Native Americans').map(theme => theme.slug));
  
  // Resolve the fixed second slide directly, independent of random sampling.
  const openingImage = readGalleryMjs(hrefToFilePath(OPENING_OVERRIDE.galleryHref))
    .find(image => image.id === OPENING_OVERRIDE.id && isPublicVisibleImage(image));
  if (!openingImage) throw new Error('Homepage opening override must be public in its gallery.');
  const openingOverride = normalizeImage(openingImage, OPENING_OVERRIDE.galleryHref);
  const usedIds = new Set([openingOverride.id]);
  const pools = {};
  
  // Define collection paths for each pool category
  const POOL_DEFINITIONS = {
    westernCowboy: WESTERN_POOL_PATHS,
    civilWar: [
      '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Civil-War-Portraits'
    ],
    wwii: [
      '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII'
    ],
    roaring20s: [
      '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Roaring-20s-Portraits'
    ],
    painterlyLandscapes: [
      '/Galleries/Painterly-Fine-Art-Photography/Landscapes'
    ],
    painterlyTransportation: [
      '/Galleries/Painterly-Fine-Art-Photography/Transportation'
    ],
    traditionalLandscapes: [
      '/Galleries/Fine-Art-Photography/Landscapes'
    ],
    traditionalTransportation: [
      '/Galleries/Fine-Art-Photography/Transportation'
    ],
    traditionalOther: [
      '/Galleries/Fine-Art-Photography/Architecture',
      '/Galleries/Fine-Art-Photography/Rural-Americana',
      '/Galleries/Fine-Art-Photography/Wildlife'
    ]
  };
  
  // Build each pool
  for (const [poolName, collectionPaths] of Object.entries(POOL_DEFINITIONS)) {
    console.log(`Building ${poolName} pool...`);
    
    const sources = findGallerySourcesByCollection(siteNav, collectionPaths);
    console.log(`  Found ${sources.length} gallery-source entries`);
    
    const candidates = buildPool(sources, usedIds);
    // The fixed Western image occupies one of the existing 100 Western slots.
    const limit = poolName === 'westernCowboy' ? WESTERN_POOL_LIMIT - 1 : OTHER_POOL_LIMIT;
    pools[poolName] = sampleImages(candidates, limit);
    
    // Mark used IDs so other pools don't duplicate
    pools[poolName].forEach(img => usedIds.add(img.id));
    
    console.log(`  → ${pools[poolName].length} sampled from ${candidates.length} eligible images\n`);
  }
  
  // Add hero metadata
  const output = {
    generated: new Date().toISOString(),
    heroIds: HERO_IDS,
    heroWebpSrcs: HERO_WEBP_SRCS,
    openingOverride,
    pools
  };
  
  // Write to public folder
  const outputPath = path.join(__dirname, '..', 'public', 'carouselPools.json');
  // Compact JSON saves transfer/parse bytes without shortening authored text.
  fs.writeFileSync(outputPath, JSON.stringify(output) + '\n');
  
  console.log(`✅ Generated ${outputPath}`);
  
  // Summary
  const totalImages = Object.values(pools).reduce((sum, pool) => sum + pool.length, 0);
  console.log(`   Total images across all pools: ${totalImages}`);
  const {generateSectionCarouselPools} = await import('./generate-section-carousel-pools.mjs');
  await generateSectionCarouselPools();
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
