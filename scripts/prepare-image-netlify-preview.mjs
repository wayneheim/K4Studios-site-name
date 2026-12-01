import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const target = path.join(root, "tmp/image-netlify-preview");
const refresh = process.argv.includes('--refresh');
if (fs.existsSync(target) && !refresh) throw Error("Preview checkout already exists; pass --refresh to update it from the current source.");
const previewOrigin = "https://k4-image-preview.wayneheim.workers.dev";
fs.mkdirSync(target, { recursive: true });
const omitted = new Set(["node_modules", ".git", ".wrangler", "tmp", "local-backups"]);
const filter = (filename) => !path.relative(root, filename).split(path.sep).some((part) => omitted.has(part) || part.startsWith(".env") || part.startsWith(".dev.vars"));
for (const directory of ["src", "public", "scripts", "netlify", "docs/merchant-feed-flip-2026-11-30"])
  fs.cpSync(path.join(root, directory), path.join(target, directory), { recursive: true, filter });
for (const filename of ["package.json", "package-lock.json", "astro.config.mjs", "tailwind.config.js", "tsconfig.json", ".gitignore"])
  fs.copyFileSync(path.join(root, filename), path.join(target, filename));
const profileRelative='cloudflare-worker/src/images/profiles.js';
fs.mkdirSync(path.dirname(path.join(target,profileRelative)),{recursive:true});
fs.copyFileSync(path.join(root,profileRelative),path.join(target,profileRelative));
// Netlify's dependency tracer must see real files inside this build root.
// A shared junction makes its SSR packaging attempt privileged Windows symlinks.
if (fs.existsSync(path.join(target,'node_modules/astro/package.json'))) {
  // Reuse the existing real dependency tree while refreshing source and public files.
} else if (process.platform === "win32") {
  const copy = spawnSync("robocopy", [path.join(root,"node_modules"), path.join(target,"node_modules"), "/E", "/MT:16", "/XJ", "/NFL", "/NDL", "/NP", "/NJH", "/NJS", "/R:1", "/W:1"], { windowsHide: true, stdio: "ignore" });
  if (copy.error || copy.status >= 8) throw Error("Could not copy preview dependencies");
} else fs.cpSync(path.join(root,"node_modules"), path.join(target,"node_modules"), { recursive: true, dereference: true });
fs.mkdirSync(path.join(target, ".netlify"), { recursive:true });
fs.writeFileSync(path.join(target, ".netlify/state.json"), JSON.stringify({ siteId: "0849dde2-1b6e-4016-b0f4-1d609f1b8283" }));
const readinessPath = path.join(target, "src/data/imageDeliveryReady.json");
const readiness = JSON.parse(fs.readFileSync(readinessPath));
readiness.enabled = true;
readiness.acquisitionEnabled = true;
fs.writeFileSync(readinessPath, JSON.stringify(readiness, null, 2) + "\n");
let config = fs.readFileSync(path.join(root, "netlify.toml"), "utf8")
  .replace("[build]\n", "[build]\n  base = " + JSON.stringify(target.replaceAll("\\", "/")) + '\n  publish = "dist"\n')
  .replace("[build]\r\n", "[build]\r\n  base = " + JSON.stringify(target.replaceAll("\\", "/")) + '\r\n  publish = "dist"\r\n')
  .replaceAll("https://k4-image-proxy.wayneheim.workers.dev", previewOrigin)
  .replaceAll("https://k4-analytics.wayneheim.workers.dev", previewOrigin)
  .replaceAll("https://edge.k4studios.com", previewOrigin);
// Draft-only SEO headers apply to the whole output. No production config changes.
config = config.replace('[[redirects]]', `[[redirects]]\nfrom = "/__k4img/view"\nto = "${previewOrigin}/__k4img/view"\nstatus = 200\nforce = true\n\n[[redirects]]\nfrom = "/__k4stats"\nto = "${previewOrigin}/__k4stats"\nstatus = 200\nforce = true\n\n[[redirects]]\nfrom = "/__k4stats/*"\nto = "${previewOrigin}/__k4stats/:splat"\nstatus = 200\nforce = true\n\n[[redirects]]`);
config += '\n[[headers]]\nfor = "/*"\n[headers.values]\nX-Robots-Tag = "noindex, nofollow, noarchive"\n';
config += '\n[[headers]]\nfor = "/img/*"\n[headers.values]\nCache-Control = "public, max-age=0, must-revalidate"\nCDN-Cache-Control = "no-store"\nNetlify-CDN-Cache-Control = "no-store"\n';
fs.writeFileSync(path.join(target, "netlify.toml"), config);
for (const filename of ["public/_redirects", "src/utils/analytics.ts", "src/components/FeaturedCollection.astro", "src/components/GalleryPreviewStrip.astro", "src/pages/index.astro", "src/components/TombstoneNav.jsx", "src/components/TombstoneNavMobileBust.jsx", "src/components/TombstoneNavMobileBustV4.jsx"]) {
  const dest = path.join(target, filename);
  fs.writeFileSync(dest, fs.readFileSync(dest,"utf8").replaceAll("https://edge.k4studios.com", previewOrigin));
}
// _redirects takes precedence over TOML. Keep test Stats on the Netlify origin
// as a proxy; a 301 would move its login and POSTs onto the workers.dev origin.
const draftRedirects = path.join(target, 'public/_redirects');
fs.writeFileSync(draftRedirects, fs.readFileSync(draftRedirects,'utf8').split('\n').map(line => /^\/__k4stats(?:\s|\/)/.test(line) ? line.replace(/301!?\s*$/, '200!') : line).join('\n'));
fs.appendFileSync(path.join(target, "public/_headers"), "\n/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n");
fs.appendFileSync(path.join(target, "public/_headers"), "\n/img/*\n  Cache-Control: public, max-age=0, must-revalidate\n  CDN-Cache-Control: no-store\n  Netlify-CDN-Cache-Control: no-store\n");
fs.writeFileSync(path.join(target, "public/robots.txt"), "User-agent: *\nDisallow: /\n");
const gallery = "/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color";
fs.mkdirSync(path.join(target, "public/image-preview"), { recursive:true });
fs.writeFileSync(path.join(target, "public/image-preview/index.html"), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>K4 image delivery preview</title><style>body{background:#171818;color:#eee;font:18px/1.6 system-ui;max-width:850px;margin:40px auto;padding:20px}a{color:#e4c38c}li{margin:12px 0}h1{font-size:32px}</style><h1>Image delivery preview</h1><p>This draft uses the locally built website and the separate R2 image preview service. S/M use WebP at quality 60/50. Larger display files remain JPEG. The live website is unchanged.</p><ul><li><a href="/">Homepage</a></li><li><a href="${gallery}">Gallery homepage and preview grids</a></li><li><a href="${gallery}/all">All-images grid</a></li><li><a href="${gallery}/i-rTwWXgw">Chapter viewer, chapter grid, and zoom</a></li><li><a href="/img/i-rTwWXgw/s.webp">Small WebP</a> · <a href="/img/i-rTwWXgw/m.webp">Medium WebP</a> · <a href="/img/i-rTwWXgw/xl.jpg">XL JPEG</a> · <a href="/img/i-rTwWXgw/s.jpg">Existing small JPEG endpoint</a></li></ul><p>Use this draft for image and navigation testing. The Stats controls remain in the separate local preview; production analytics and order systems have not been deployed by this workflow.</p></html>`);
const previewIndex = path.join(target, 'public/image-preview/index.html');
fs.writeFileSync(previewIndex, fs.readFileSync(previewIndex,'utf8').replace('S/M use WebP at quality 60/50. Larger display files remain JPEG.','S/M/L use WebP at quality 60/50/75. XL/X2 remain JPEG.').replace('<ul>','<ul><li><a href="/image-preview/large-webp/">L JPEG/WebP comparison</a></li>'));
fs.writeFileSync(previewIndex, fs.readFileSync(previewIndex, 'utf8').replace('The Stats controls remain in the separate local preview; production analytics and order systems have not been deployed by this workflow.', '<a href="/__k4stats">Open private Image Manager test controls</a>. The separate test login is required. Production analytics and order systems remain unchanged.'));
fs.writeFileSync(path.join(root, "tmp/image-migration/netlify-preview-checkout.json"), JSON.stringify({ path: target, imageOrigin: previewOrigin, readyImages: Object.keys(readiness.images).length, productionReadinessChanged: false }, null, 2)+"\n");
console.log(JSON.stringify({ path: target, readyImages: Object.keys(readiness.images).length, buildEnv: { PUBLIC_IMAGE_R2_ENABLED: "true", PUBLIC_IMAGE_PROXY_ORIGIN: "" } }, null, 2));
