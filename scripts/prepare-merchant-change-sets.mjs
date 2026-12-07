// Build independently applicable review patches without touching Git's index.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
const root = process.cwd(), output = path.join(root, 'tmp/merchant-change-sets');
fs.mkdirSync(output, {recursive:true});
const head = file => execFileSync('git', ['show', 'HEAD:'+file], {encoding:'utf8', stdio:['ignore','pipe','ignore']}).replaceAll('\r\n','\n');
const current = file => fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
const replace = (text, before, after) => {assert.ok(text.includes(before), 'Missing replacement: '+before.slice(0,100)); return text.replace(before, after);};
const categories = {A:new Map(),B:new Map()};
const fullA = ['scripts/build-local-fast.mjs','scripts/sanitize-public-output.cjs','src/components/RebuiltScrollGrid.jsx',
 'src/components/gallery/GridOimFootnote.astro','src/components/gallery/GridOimSeal.astro',
 'src/data/seriesAvailability.js'];
const newA = ['scripts/build-local-complete.mjs','scripts/sanitize-public-output-fast.mjs','scripts/published-registry-index.test.mjs',
 'scripts/benchmark-sitemap-git.mjs','src/utils/publishedRegistryIndex.mjs','src/data/publishedClassification.mjs'];
for (const file of [...fullA,...newA]) categories.A.set(file,current(file));
let resolver=head('src/data/commerceResolver.js');
resolver=replace(resolver,'import { resolveImageSeries } from "./seriesAvailability.js";',
 'import { resolveImageSeries } from "./seriesAvailability.js";\nimport { createSeriesIdLookup } from \'../utils/publishedRegistryIndex.mjs\';\nconst publishedSeriesLookup = createSeriesIdLookup(seriesRegistry);');
resolver=replace(resolver,'    registry: seriesRegistry,','    registry: seriesRegistry,\n    lookup: publishedSeriesLookup,');
categories.A.set('src/data/commerceResolver.js',resolver);
let payload=head('src/utils/buildDirectImagePayload.js');
payload=replace(payload,'import { findSeriesId, getConfiguredSeries } from "../data/seriesAvailability.js";',
 'import { getConfiguredSeries } from "../data/seriesAvailability.js";\nimport { createSeriesIdLookup } from \'./publishedRegistryIndex.mjs\';\nconst findPublishedSeriesId = createSeriesIdLookup(seriesRegistry);');
payload=replace(payload,'findSeriesId(entry.id, galleryPath, seriesRegistry)','findPublishedSeriesId(entry.id, galleryPath)');
categories.A.set('src/utils/buildDirectImagePayload.js',payload);
let base = head('src/components/ChapterGalleryBase.jsx');
base = replace(base,"import contentClassificationRegistry from '../data/contentClassificationRegistry.json';\nimport { isOimImage } from '../utils/contentReview.mjs';", "import { isPublishedOimImage } from '../data/publishedClassification.mjs';");
base = replace(base,'isOimImage(currentImageData?.id, basePath, contentClassificationRegistry)','isPublishedOimImage(currentImageData?.id, basePath)');
categories.A.set('src/components/ChapterGalleryBase.jsx',base);
categories.A.set('src/components/ChapterGalleryDirect.jsx',replace(head('src/components/ChapterGalleryDirect.jsx'),
 'const galleryLoaders = import.meta.glob("../data/**/*.mjs");',
 "const galleryLoaders = import.meta.glob([\n  '../data/Galleries/**/*.mjs',\n  '../data/Other/Archive/Archive.mjs',\n  '../data/Other/K4-Select-Series/Engrained/Engrained-Series.mjs',\n]);"));
let merchant = head('src/data/commerce/merchantOffers.js');
merchant = replace(merchant,'import { resolveImageSeries } from "../seriesAvailability.js";',
 'import { resolveImageSeries } from "../seriesAvailability.js";\nimport { createSeriesIdLookup } from \'../../utils/publishedRegistryIndex.mjs\';\nconst publishedSeriesLookup = createSeriesIdLookup(seriesRegistry);');
merchant = replace(merchant,'    registry: seriesRegistry,','    registry: seriesRegistry,\n    lookup: publishedSeriesLookup,');
categories.A.set('src/data/commerce/merchantOffers.js',merchant);
for (const file of ['src/components/SeriesOrderModal.jsx','src/components/EngrainedOrderModal.jsx','src/components/commerce/MerchantSelectedPrint.jsx']) categories.B.set(file,current(file));
let order = head('src/components/commerce/CollectionOrderModal.jsx');
order = "import MerchantSelectedPrint from './MerchantSelectedPrint.jsx';\n"+order;
order = replace(order,'  paperAlternativeLoading = false,','  paperAlternativeLoading = false,\n  initialProductKey = null,');
const combined = current('src/components/commerce/CollectionOrderModal.jsx');
const selectionStart=combined.indexOf('            {!loading && initialProductKey');
const selectionEnd=combined.indexOf('onAdd={saveProduct} />}',selectionStart)+'onAdd={saveProduct} />}'.length;
const selectionUi = combined.slice(selectionStart,selectionEnd)+'\n';
assert.ok(selectionUi.includes('MerchantSelectedPrint'));
order = replace(order,'            {loading ? (',selectionUi+'\n            {loading ? (');
categories.B.set('src/components/commerce/CollectionOrderModal.jsx',order);
let chapter = head('src/components/ChapterGalleryBase.jsx');
for (const name of ['EngrainedOrderModal','SeriesOrderModal']) {
 const expression = new RegExp('(<'+name+'[\\s\\S]*?trackEvent=\\{track\\})');
 assert.ok(expression.test(chapter)); chapter = chapter.replace(expression,'$1\n            initialProductKey={selectedMerchantProductKey}');
}
categories.B.set('src/components/ChapterGalleryBase.jsx',chapter);
const manifest = {base:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(), categories:{},
 workspaceIndexChanged:false, unrelatedWorkingChangesIncluded:false};
for (const [name,files] of Object.entries(categories)) {
 let patch = '';
 for (const [file,after] of files) {
  let before = null;try {before=head(file);}catch{}
  const left = path.join(output,name,'before',file), right = path.join(output,name,'after',file);
  fs.mkdirSync(path.dirname(left),{recursive:true}); fs.mkdirSync(path.dirname(right),{recursive:true});
  if(before!==null)fs.writeFileSync(left,before); fs.writeFileSync(right,after);
  const result=spawnSync('git',['diff','--no-index','--no-ext-diff','--unified=0','--',before===null?'/dev/null':left,right],{encoding:'utf8',stdio:['ignore','pipe','ignore']});
  assert.ok([0,1].includes(result.status),'Patch diff failed');
  let difference=result.stdout.replaceAll(left.replaceAll('\\','/'),'a/'+file).replaceAll(right.replaceAll('\\','/'),'b/'+file);
  difference=difference.replace(/^diff --git .*$/m,`diff --git a/${file} b/${file}`).replace(/^--- .*$/m,'--- '+(before===null?'/dev/null':'a/'+file)).replace(/^\+\+\+ .*$/m,'+++ b/'+file);
  patch+=difference;
 }
 fs.writeFileSync(path.join(output,name+'.patch'),patch);
 manifest.categories[name]={files:[...files.keys()],patch:'tmp/merchant-change-sets/'+name+'.patch'};
}
fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify(manifest,null,2));
