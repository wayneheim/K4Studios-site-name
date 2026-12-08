/**
 * generate-image-manifest.cjs
 * 
 * Extracts all image IDs and their SmugMug origin paths from .mjs gallery files.
 * Outputs a consolidated manifest for the Cloudflare Worker proxy.
 * 
 * DOES NOT modify source .mjs files - extract only.
 * 
 * Output format:
 * {
 *   "i-ncFcHDM": {
 *     "s": "/.../S/...-S.jpg",
 *     "m": "/.../L/...-L.jpg",
 *     "l": "/.../XL/...-XL.jpg",
 *     "xl": "/.../XL/...-XL.jpg",
 *     "src": "/.../XL/...-XL.jpg"
 *   }
 * }
 * 
 * Usage: node scripts/generate-image-manifest.cjs
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const DATA_DIR = path.join(__dirname, '..', 'src', 'data');
const ARCHIVE_DATA_DIRS = new Set([
  path.join(DATA_DIR, 'Other', 'Photo-Shoots').toLowerCase(),
]);
const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'image-manifest.json');

// Pattern to detect backup/copy files (e.g., Color-copy.mjs, file-bak.mjs, file copy.mjs)
const BACKUP_PATTERN = /[-_\s](copy|bak|backup|old)(\d*|[-_\s].*)?\.mjs$/i;

// Files to exclude from manifest generation (stale/duplicate data)
const EXCLUDED_FILES = ['MasterGalleryData.mjs'];

const SIZE_RANK = Object.freeze({
  TI: 1,
  S: 2,
  M: 3,
  L: 4,
  XL: 5,
  UNKNOWN: 0
});

const DESIRED_RANK_BY_KEY = Object.freeze({
  s: SIZE_RANK.S,
  m: SIZE_RANK.M,
  l: SIZE_RANK.L,
  xl: SIZE_RANK.XL,
  src: SIZE_RANK.XL
});

function isHiddenImage(item) {
  const visibility = String(item?.visibility ?? '').trim().toLowerCase();
  return visibility !== 'show' && visibility !== 'normal';
}

function detectUrlSizeRank(url) {
  if (!url) return SIZE_RANK.UNKNOWN;
  try {
    // Prefer path segment when present
    const segMatch = String(url).match(/\/(Ti|S|M|L|XL)\//);
    if (segMatch) return SIZE_RANK[String(segMatch[1]).toUpperCase()] ?? SIZE_RANK.UNKNOWN;

    // Fallback to suffix (rare)
    const suffixMatch = String(url).match(/-(Ti|S|M|L|XL)\.(?:jpe?g|png|webp|gif|avif)(?:\?.*)?$/i);
    if (suffixMatch) return SIZE_RANK[String(suffixMatch[1]).toUpperCase()] ?? SIZE_RANK.UNKNOWN;
  } catch {
    // ignore
  }
  return SIZE_RANK.UNKNOWN;
}

function pickPreferredUrl(existingUrl, candidateUrl, desiredRank) {
  if (!candidateUrl) return existingUrl;
  if (!existingUrl) return candidateUrl;

  // A newer SmugMug revision supersedes cached derivatives of the same frame,
  // including copies generated before an owner removed a watermark.
  const current = String(existingUrl).match(/\/(i-[A-Za-z0-9]+)\/(\d+)\//);
  const candidate = String(candidateUrl).match(/\/(i-[A-Za-z0-9]+)\/(\d+)\//);
  if (current && candidate && current[1] === candidate[1] && current[2] !== candidate[2])
    return Number(candidate[2]) > Number(current[2]) ? candidateUrl : existingUrl;

  const existingRank = detectUrlSizeRank(existingUrl);
  const candidateRank = detectUrlSizeRank(candidateUrl);

  // If we can't determine sizes, avoid churn.
  if (existingRank === SIZE_RANK.UNKNOWN && candidateRank === SIZE_RANK.UNKNOWN) return existingUrl;
  if (existingRank === SIZE_RANK.UNKNOWN) return candidateUrl;
  if (candidateRank === SIZE_RANK.UNKNOWN) return existingUrl;

  const existingIsBigEnough = existingRank >= desiredRank;
  const candidateIsBigEnough = candidateRank >= desiredRank;

  // Prefer any option that meets/exceeds desired size.
  if (existingIsBigEnough && !candidateIsBigEnough) return existingUrl;
  if (!existingIsBigEnough && candidateIsBigEnough) return candidateUrl;

  // If both meet/exceed desired size, choose the closest-to-desired (smallest that is still >= desired).
  if (existingIsBigEnough && candidateIsBigEnough) {
    const existingDiff = existingRank - desiredRank;
    const candidateDiff = candidateRank - desiredRank;
    if (candidateDiff < existingDiff) return candidateUrl;
    if (existingDiff < candidateDiff) return existingUrl;
    // Tie-breaker: keep existing
    return existingUrl;
  }

  // If neither meets desired, choose the largest available.
  if (candidateRank > existingRank) return candidateUrl;
  return existingUrl;
}

function mergeUrlsByQuality(existing = {}, incoming = {}) {
  const merged = { ...existing };
  for (const key of ['s', 'm', 'l', 'xl', 'src']) {
    if (!incoming[key]) continue;
    const desiredRank = DESIRED_RANK_BY_KEY[key] ?? SIZE_RANK.UNKNOWN;
    merged[key] = pickPreferredUrl(merged[key], incoming[key], desiredRank);
  }

  // Ensure `src` is the best available overall (used as last-resort fallback in the worker).
  const bestOverall = ['xl', 'l', 'm', 's', 'src']
    .map(k => merged[k])
    .filter(Boolean)
    .sort((a, b) => detectUrlSizeRank(b) - detectUrlSizeRank(a))[0];

  if (bestOverall) merged.src = bestOverall;
  return merged;
}

// Recursively find all .mjs files (excluding backups)
function findMjsFiles(dir, files = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Skip node_modules, backups, etc.
      const normalizedDir = fullPath.toLowerCase();
      if (!['node_modules', 'backups', '.git'].includes(entry.name) && !ARCHIVE_DATA_DIRS.has(normalizedDir)) {
        findMjsFiles(fullPath, files);
      }
    } else if (entry.name.endsWith('.mjs')) {
      if (EXCLUDED_FILES.includes(entry.name)) {
        continue;
      }
      // Skip backup/copy files
      if (BACKUP_PATTERN.test(entry.name)) {
        continue;
      }
      files.push(fullPath);
    }
  }
  return files;
}

function isSmugMugUrl(url) {
  return typeof url === 'string' && /^https:\/\/photos\.smugmug\.com/i.test(url);
}

function toSmugMugOriginPath(url) {
  if (!isSmugMugUrl(url)) return url;
  try {
    return new URL(url).pathname;
  } catch {
    return url.replace(/^https:\/\/photos\.smugmug\.com/i, '');
  }
}

function urlMatchesId(url, id) {
  return typeof url === 'string' && typeof id === 'string' && url.includes(`/${id}/`);
}

function extractImagesFromGalleryData(galleryData) {
  const images = [];
  if (!Array.isArray(galleryData)) return images;

  for (const item of galleryData) {
    const id = item && typeof item.id === 'string' ? item.id : '';
    if (!id.startsWith('i-') || id === 'i-k4studios') continue;
    if (isHiddenImage(item)) continue;

    const urls = {};
    if (isSmugMugUrl(item.srcS) && urlMatchesId(item.srcS, id)) urls.s = toSmugMugOriginPath(item.srcS);
    if (isSmugMugUrl(item.srcM) && urlMatchesId(item.srcM, id)) urls.m = toSmugMugOriginPath(item.srcM);
    if (isSmugMugUrl(item.srcL) && urlMatchesId(item.srcL, id)) urls.l = toSmugMugOriginPath(item.srcL);
    if (isSmugMugUrl(item.srcXL) && urlMatchesId(item.srcXL, id)) urls.xl = toSmugMugOriginPath(item.srcXL);
    if (isSmugMugUrl(item.src) && urlMatchesId(item.src, id)) urls.src = toSmugMugOriginPath(item.src);

    if (Object.keys(urls).length > 0) {
      images.push({ id, urls });
    }
  }

  return images;
}

async function loadGalleryData(filePath) {
  const fileUrl = pathToFileURL(filePath).href;
  const mod = await import(`${fileUrl}?t=${Date.now()}`);

  if (Array.isArray(mod.galleryData)) return mod.galleryData;
  // Picture Shows carry the same display sources under storyData. Keep them in
  // the proxy manifest so R2 delivery has its normal SmugMug fallback available.
  if (Array.isArray(mod.storyData)) return mod.storyData;
  if (Array.isArray(mod.default)) return mod.default;
  return [];
}

// Main execution
async function main() {
  console.log('🔍 Scanning for .mjs gallery files...');
  
  const mjsFiles = findMjsFiles(DATA_DIR);
  console.log(`   Found ${mjsFiles.length} .mjs files (excluding backups/copies)`);
  
  const manifest = {};
  let imageCount = 0;
  let urlCount = 0;
  let skippedFiles = 0;
  
  for (const filePath of mjsFiles) {
    try {
      const galleryData = await loadGalleryData(filePath);
      const images = extractImagesFromGalleryData(galleryData);
      
      if (images.length === 0) {
        skippedFiles++;
        continue;
      }
      
      for (const { id, urls } of images) {
        // Merge with existing (in case same image appears in multiple galleries)
        if (manifest[id]) {
          manifest[id] = mergeUrlsByQuality(manifest[id], urls);
        } else {
          manifest[id] = mergeUrlsByQuality({}, urls);
          imageCount++;
        }
        urlCount += Object.keys(urls).length;
      }
    } catch (e) {
      console.warn(`   ⚠️ Error processing ${path.basename(filePath)}: ${e.message}`);
    }
  }
  
  // Write manifest
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(manifest, null, 2));
  
  const fileSizeKB = (fs.statSync(OUTPUT_FILE).size / 1024).toFixed(1);
  
  console.log('');
  console.log('✅ Manifest generated successfully!');
  console.log(`   📁 Output: ${OUTPUT_FILE}`);
  console.log(`   🖼️  Images: ${imageCount.toLocaleString()}`);
  console.log(`   🔗 URLs: ${urlCount.toLocaleString()}`);
  console.log(`   📦 Size: ${fileSizeKB} KB`);
  console.log(`   ⏭️  Skipped: ${skippedFiles} files (no images found)`);
}

main().catch(console.error);
