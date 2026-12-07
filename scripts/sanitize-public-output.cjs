const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const TARGET_DIRS = [process.argv[2] || 'dist'];

const REPLACEMENTS = [
  // Public pages and client bundles must never send a shopper or crawler to the
  // legacy SmugMug storefront. Preserve the path as a first-party K4 URL; the
  // private fulfillment registry is deployed separately to the commerce worker.
  [/https:\/\/wayne-heim\.smugmug\.com/g, 'https://www.k4studios.com'],
  [/https:\/\/wayne-heim\.smugmug\.com\/Other\/Photo-Shoots-and-Themes/g, 'https://wayne-heim.smugmug.com/Other/Photo%2DShoots-and-Themes'],
  [/https:\/\/wayne-heim\.smugmug\.com\/Other\/Photo-Shoots/g, 'https://wayne-heim.smugmug.com/Other/Photo%2DShoots'],
  [/\/Other\/Photo-Shoots-and-Themes/g, '/Other/Photo%2DShoots-and-Themes'],
  [/\/Other\/Photo-Shoots/g, '/Other/Photo%2DShoots'],
];

const SEARCH_STRINGS = [
  'https://wayne-heim.smugmug.com',
  'https://wayne-heim.smugmug.com/Other/Photo-Shoots-and-Themes',
  'https://wayne-heim.smugmug.com/Other/Photo-Shoots',
  '/Other/Photo-Shoots-and-Themes',
  '/Other/Photo-Shoots',
];

const TEXT_EXTENSIONS = new Set([
  '.css',
  '.html',
  '.js',
  '.json',
  '.mjs',
  '.txt',
  '.xml',
  '',
]);

function shouldScan(filePath) {
  if (path.basename(filePath) === 'image-manifest.json') return false;
  // Keep legacy redirect targets intact; this file is routing configuration,
  // not customer-visible page or client code.
  if (path.basename(filePath) === '_redirects') return false;
  return TEXT_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function sanitizeFile(filePath) {
  if (!shouldScan(filePath)) return 0;

  const original = fs.readFileSync(filePath, 'utf8');
  const sanitized = sanitizePublicText(original);

  if (sanitized === original) return 0;
  if (!process.argv.includes('--dry-run')) fs.writeFileSync(filePath, sanitized);
  return 1;
}

function sanitizePublicText(original) {
  let result = original;
  for (const [pattern, replacement] of REPLACEMENTS) result = result.replace(pattern, replacement);
  return result;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return 0;
  let changed = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      changed += walk(fullPath);
    } else if (entry.isFile()) {
      changed += sanitizeFile(fullPath);
    }
  }
  return changed;
}

function findCandidatesWithRipgrep(targetDirs) {
  const args = [
    '--files-with-matches',
    '--fixed-strings',
    '--no-ignore',
    '--no-messages',
  ];

  for (const needle of SEARCH_STRINGS) {
    args.push('-e', needle);
  }

  for (const target of targetDirs) {
    args.push(path.join(ROOT, target));
  }

  const result = spawnSync('rg', args, {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
  });

  // rg exits 1 for "no matches"; other non-zero codes fall back to the safe
  // full walk so builds still work on machines without rg.
  if (result.error || result.status > 1) return null;

  return result.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((filePath) => path.resolve(ROOT, filePath));
}

module.exports = { sanitizePublicText, shouldScan };
if (require.main === module) {
const started = performance.now();
let changedFiles = 0;
const candidateScanStarted = performance.now();
const candidates = process.argv.includes('--walk') ? null : findCandidatesWithRipgrep(TARGET_DIRS);
const candidateScanMilliseconds = performance.now() - candidateScanStarted;

if (candidates) {
  for (const filePath of candidates) {
    if (filePath.includes(`${path.sep}image-manifest.json`)) continue;
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      changedFiles += sanitizeFile(filePath);
    }
  }
} else {
  for (const target of TARGET_DIRS) {
    changedFiles += walk(path.join(ROOT, target));
  }
}

console.log(`[sanitize-public-output] ${process.argv.includes('--dry-run') ? 'Would rewrite' : 'Rewrote'} ${changedFiles} public output files`);
if (process.argv.includes('--profile')) console.log(JSON.stringify({ sanitizer: 'legacy', candidateScanMilliseconds,
  transformAndWriteMilliseconds: performance.now() - started - candidateScanMilliseconds,
  totalMilliseconds: performance.now() - started, changedFiles, dryRun: process.argv.includes('--dry-run') }));
}
