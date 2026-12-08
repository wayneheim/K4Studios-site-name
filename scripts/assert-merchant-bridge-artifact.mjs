import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';
import {validateFullMerchant} from './validate-full-merchant.mjs';
import {legacyMerchantTarget} from '../src/lib/commerce/merchantRedirects.mjs';

export function assertMerchantBridgeArtifact(workspaceRoot = process.cwd()) {
  const manifestPath = path.join(workspaceRoot, 'src/data/commerce/legacySketchPaths.generated.json');
  if (!fs.existsSync(manifestPath)) return { bridge: 0 };
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const output = path.resolve(workspaceRoot, 'dist');
  if (!manifest.paths?.length || new Set(manifest.paths).size !== manifest.paths.length) throw Error('Invalid static Sketch manifest');
  const missing = [];
  const routing=JSON.parse(fs.readFileSync(path.join(output,'merchant-canonical-paths.json')));
  const redirects=fs.readFileSync(path.join(output,'_redirects'),'utf8');
  for (const pathname of manifest.paths) {
    const target=legacyMerchantTarget(pathname,routing);
    if(!target){
      if(!redirects.includes(pathname+' /410.html 410!'))missing.push(pathname);
      continue;
    }
    const filename = path.resolve(output, '.' + decodeURIComponent(new URL(target).pathname), 'index.html');
    if (!filename.startsWith(output + path.sep) || !fs.existsSync(filename) || fs.statSync(filename).size === 0) missing.push(pathname);
  }
  if (missing.length) throw Error(`Missing ${missing.length} retired Sketch redirect destinations; first: ${missing[0]}`);
  const edgeSource = fs.readFileSync(path.join(workspaceRoot,'netlify/edge-functions/smart-404-edge.ts'),'utf8');
  if (edgeSource.includes('renderMerchantSketchVariant') || fs.existsSync(path.join(workspaceRoot,'src/pages/internal/merchant-sketch/[...artwork].astro'))) throw Error('Legacy Sketch SSR must remain retired');
  console.log(`[deploy:merchant-guard] PASS: ${manifest.paths.length} retired Sketch URLs resolve to physical artwork HTML or explicit 410 rules`);
  const candidate = path.join(workspaceRoot, 'docs/merchant-feed-flip-2026-11-30/candidate/google-merchant-feed.xml');
  let variants = 0;
  const releasePath=path.join(output,'merchant-release.json');
  const shared=fs.existsSync(releasePath)&&JSON.parse(fs.readFileSync(releasePath,'utf8')).mode==='shared';
  if(shared) {variants=validateFullMerchant({root:workspaceRoot}).eligibleValidated;}
  if (!shared && fs.existsSync(candidate)) {
    const parsed = new XMLParser({ parseTagValue:false }).parse(fs.readFileSync(candidate,'utf8'));
    const items = parsed.rss.channel.item;
    const missingVariants = items.filter(item => {
      const url = new URL(item['g:link']);
      const filename = path.resolve(output, '.' + decodeURIComponent(url.pathname), 'index.html');
      return url.origin !== 'https://www.k4studios.com' || !filename.startsWith(output + path.sep) || !fs.existsSync(filename) || fs.statSync(filename).size === 0;
    });
    if (missingVariants.length) throw Error(`Missing ${missingVariants.length} preselected Merchant landing pages; first: ${missingVariants[0]['g:link']}`);
    variants = items.length;
    console.log(`[deploy:merchant-guard] PASS: ${variants} candidate variant URLs have static HTML`);
  }
  const collectionsFile = path.join(workspaceRoot,'src/data/collectionStaticViews.generated.json');
  if (fs.existsSync(collectionsFile)) {
    const collections = JSON.parse(fs.readFileSync(collectionsFile,'utf8'));
    for (const [route, entry] of Object.entries(collections.routes)) {
      const source = fs.readFileSync(path.join(workspaceRoot,entry.component.slice(1)),'utf8');
      if (!/export const prerender = true/.test(source)) throw Error('Collection reverted to SSR: '+route);
      for (const suffix of ['', ...entry.themes.map(theme=>'/themes/'+theme), '/themes/__empty']) {
        if (!fs.existsSync(path.join(output,route+suffix,'index.html'))) throw Error('Missing static collection view: '+route+suffix);
      }
    }
    console.log(`[deploy:static-guard] PASS: ${Object.keys(collections.routes).length} collections and their theme views have physical HTML`);
  }
  const snapshotsFile = path.join(workspaceRoot,'src/data/Other/Expeditions/gallerySnapshots.generated.json');
  if (fs.existsSync(snapshotsFile)) {
    const snapshots = JSON.parse(fs.readFileSync(snapshotsFile,'utf8'));
    for (const [slug, gallery] of Object.entries(snapshots.galleries)) {
      const pages = Math.max(1,Math.ceil(gallery.total/24));
      for (let page=1;page<=pages;page++) {
        if (!fs.existsSync(path.join(output,'Other/Expeditions',slug,page>1?'pages/'+page:'','index.html'))) throw Error('Missing static Expedition page: '+slug+' '+page);
      }
    }
    console.log('[deploy:static-guard] PASS: Expedition pagination has physical HTML');
  }
  return { bridge: manifest.paths.length, variants };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) assertMerchantBridgeArtifact();
