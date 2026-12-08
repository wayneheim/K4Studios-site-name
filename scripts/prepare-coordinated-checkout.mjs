import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const root=process.cwd(),directory=path.join(root,'tmp/merchant-coordinated'),checkout=path.join(directory,'release');
assert.ok(!fs.existsSync(checkout),'Use a fresh isolated release directory.');
fs.mkdirSync(checkout,{recursive:true});
execFileSync('tar',['-xf',path.join(root,'tmp/merchant-controlled/source.tar'),'-C',checkout]);
const manifest=JSON.parse(fs.readFileSync('tmp/merchant-change-sets/manifest.json'));
const extra=[
 'src/components/GalleryShellCore.astro','src/layouts/BaseLayout.astro','src/components/commerce/SharedPrintSelection.jsx',
 'src/components/commerce/SharedSelectedPrintPurchase.jsx','src/lib/commerce/sharedProductGroup.mjs','src/lib/commerce/merchantRedirects.mjs',
 'src/data/commerce/sharedCatalog.server.js','src/data/commerce/merchantPolicies.mjs','src/data/commerce/merchantArchitecture.json',
 'src/data/commerce/merchantInventory.js','src/pages/[...gallery]/[imageId]/print/[variant].astro',
 'netlify/edge-functions/smart-404-edge.ts','netlify/edge-functions/_shared/merchantRouting.generated.js','netlify.toml',
 'scripts/build-astro-fast.mjs','scripts/generate-merchant-products.mjs','scripts/generate-sitemap-data.mjs','scripts/assert-merchant-bridge-artifact.mjs',
 'scripts/lib/merchant-release-inputs.mjs','scripts/finalize-shared-merchant.mjs','scripts/validate-full-merchant.mjs','scripts/shared-product-group.test.mjs',
 'scripts/audit-merchant-shared-rendering.mjs','scripts/prepare-merchant-release.mjs','scripts/full-merchant-catalog.test.mjs',
];
const files=new Set([...manifest.categories.A.files,...manifest.categories.B.files,...extra]);
for(const file of files) {
  const target=path.resolve(checkout,file);assert.ok(target.startsWith(checkout+path.sep));
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,file),target);
}
for(const directory of ['scripts/poc/shared-products','docs/merchant-shared-release-2026-12-07'])
  fs.cpSync(path.join(root,directory),path.join(checkout,directory),{recursive:true});
for(const file of ['docs/merchant-shared-rendering-baseline-2026-12-07.json']) {
 fs.copyFileSync(path.join(root,file),path.join(checkout,file));files.add(file);
}
fs.copyFileSync('.env.local',path.join(checkout,'.env.local'));
fs.mkdirSync(path.join(checkout,'.netlify'),{recursive:true});fs.copyFileSync('.netlify/state.json',path.join(checkout,'.netlify/state.json'));
// Same-volume hard links avoid privileged Windows symlinks in the adapter's
// dependency tracer. No package installation or dependency file edits occur.
let linked=0;
function dependencies(from,to){fs.mkdirSync(to,{recursive:true});for(const entry of fs.readdirSync(from,{withFileTypes:true})) {
 const source=path.join(from,entry.name),target=path.join(to,entry.name);
 if(entry.isDirectory())dependencies(source,target);
 else if(entry.isSymbolicLink()) {
  const resolved=fs.realpathSync(source);if(fs.statSync(resolved).isDirectory())dependencies(resolved,target);else fs.linkSync(resolved,target);
 } else {fs.linkSync(source,target);linked++;}
}}
dependencies(path.join(root,'node_modules'),path.join(checkout,'node_modules'));
fs.writeFileSync(path.join(directory,'checkout-manifest.json'),JSON.stringify({base:manifest.base,checkout,files:[...files],dependencyHardlinks:linked,
  exclusions:'Unrelated image-worker, narrative/editorial, doorway and generated-output working changes are not included. .env.local remains ignored and is never published.'},null,2));
console.log(JSON.stringify({checkout,sourceFiles:files.size,dependencyHardlinks:linked}));
