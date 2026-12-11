import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {parseFragment} from 'parse5';
import {XMLParser} from 'fast-xml-parser';
import {getSharedMerchantCatalog,excludedMerchantPath} from '../src/data/commerce/sharedCatalog.server.js';
import {resolvePrintSelection,selectedCartItem} from '../src/lib/commerce/sharedProductGroup.mjs';
import {legacyMerchantTarget} from '../src/lib/commerce/merchantRedirects.mjs';
import {buildCartItem} from '../src/data/commerce/catalog.js';
import {assertMerchantFeedIntegrity} from './lib/merchant-feed-integrity.mjs';
import {fingerprintMerchantChapters} from './lib/merchant-output-fingerprint.mjs';
const parser=new XMLParser({ignoreAttributes:false,parseTagValue:false});
const attributes=text=>Object.fromEntries(parseFragment('<i '+text+'></i>').childNodes[0].attrs.map(attr=>[attr.name,attr.value]));
function revive(value) {
  const [type,data]=value;
  if(type===1)return data.map(revive);
  if(type===0&&data&&typeof data==='object')return Object.fromEntries(Object.entries(data).map(([key,value])=>[key,revive(value)]));
  return data;
}
export function decodeChapter(html) {
  const nodes=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(match=>/application\/ld\+json/i.test(match[1])).flatMap(match=>{const json=JSON.parse(match[2]);return json['@graph']||[json];});
  const canonical=[...html.matchAll(/<link\b([^>]*)>/gi)].map(match=>attributes(match[1])).find(attr=>attr.rel==='canonical')?.href;
  const viewer=[...html.matchAll(/<astro-island\b([^>]*)>/gi)].map(match=>attributes(match[1])).find(attr=>attr['component-url']?.includes('ChapterGalleryDirect'));
  const props=viewer?Object.fromEntries(Object.entries(JSON.parse(viewer.props)).map(([key,value])=>[key,revive(value)])):null;
  return {nodes,canonical,selection:props&&Object.hasOwn(props,'productGroup')?props.productGroup:props?.directImagePayload?.productGroup||null,props};
}
export function matchMerchantRedirect(pathname,rules) {
  for(const rule of rules) {
    const keys=[];
    const expression=rule.from.split('/').map(part=>part.startsWith(':')?(keys.push(part.slice(1)),'([^/]+)'):part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('/');
    const match=pathname.match(new RegExp('^'+expression+'/?$'));if(!match)continue;
    const values=Object.fromEntries(keys.map((key,index)=>[key,match[index+1]]));
    return {status:rule.status,target:rule.to.replace(/:([A-Za-z]+)/g,(_,key)=>values[key])};
  }
  return null;
}
export function validateFullMerchant({root=process.cwd(),baselineFile=path.join(root,'docs/merchant-shared-release-2026-12-07/archive/google-merchant-feed.production.xml')}={}) {
  const started=performance.now(),directory=path.join(root,'dist'),catalog=getSharedMerchantCatalog();
  const routing=JSON.parse(fs.readFileSync(path.join(directory,'merchant-canonical-paths.json'),'utf8'));
  const release=JSON.parse(fs.readFileSync(path.join(directory,'merchant-release.json'),'utf8'));
  assert.equal(release.mode,'shared');assert.equal(routing.enabled,true);
  const feed=parser.parse(fs.readFileSync(path.join(directory,'google-merchant-feed.xml'),'utf8'));
  const items=[feed.rss.channel.item].flat(),original=[parser.parse(fs.readFileSync(baselineFile,'utf8')).rss.channel.item].flat();
  const approvedFile=path.join(root,'src/data/commerce/approvedMerchantAdditions.json');
  const approvedAdditions=fs.existsSync(approvedFile)
    ? JSON.parse(fs.readFileSync(approvedFile,'utf8')).approvals.flatMap(approval=>{
      assert.ok(approval.authorization&&Array.isArray(approval.items),'Merchant additions require recorded authorization and exact item records');
      return approval.items;
    }) : [];
  const feedIntegrity=assertMerchantFeedIntegrity(items,original,catalog.byOfferId,{migration:process.env.K4_MERCHANT_MIGRATION_CHECK==='1',approvedAdditions});
  const compiled=new Map();let totalBytes=0;
  for(const group of catalog.groups.values()) {
    const canonical=new URL(group.canonicalUrl);assert.ok(!excludedMerchantPath(canonical.pathname));
    const file=path.join(directory,canonical.pathname,'index.html');assert.ok(fs.existsSync(file),'Missing canonical chapter: '+canonical.pathname);
    const html=fs.readFileSync(file,'utf8');totalBytes+=Buffer.byteLength(html);
    const page=decodeChapter(html),groups=page.nodes.filter(node=>node['@type']==='ProductGroup');
    assert.equal(groups.length,1,'Exactly one initial ProductGroup: '+canonical.pathname);
    assert.equal(page.canonical,group.canonicalUrl,'Canonical must be clean artwork URL');
    assert.equal(groups[0].productGroupID,group.groupId);assert.equal(groups[0].url,group.canonicalUrl);
    assert.equal(groups[0].hasVariant.length,group.offers.length);
    assert.ok(page.selection,'Missing pre-hydration selection model: '+canonical.pathname);
    assert.ok(!page.selection.schema,'Do not duplicate the graph in hydration data');
    assert.equal(page.selection.canonicalUrl,group.canonicalUrl);
    compiled.set(group.groupId,{page,schema:groups[0]});
  }
  let eligibleValidated=0,inStock=0,outOfStock=0;
  const commercialFields=['lineId','productKey','imageId','seriesKey','edition','editionType','size','finish','shippingRateKey','unitPrice','currency','catalogScope','expeditionSlug','quantity'];
  for(const row of catalog.byOfferId.values()) {
    const {page,schema}=compiled.get(row.group.groupId),offer=page.selection.offers.find(offer=>offer.id===row.offer.id);
    assert.ok(offer,'Offer absent from hydration payload: '+row.offer.id);
    const product=schema.hasVariant.find(product=>product.sku===row.offer.id);assert.ok(product,'SKU absent from initial structured data');
    assert.equal(product.inProductGroupWithID,row.offer.groupId);
    assert.equal(product.url,row.offer.url);assert.equal(product.offers.url,row.offer.url);
    assert.equal(Number(product.offers.price),row.offer.price);assert.equal(product.offers.priceCurrency,row.offer.currency);
    assert.equal(product.offers.availability,'https://schema.org/'+(row.offer.availability==='in_stock'?'InStock':'OutOfStock'));
    assert.ok(product.offers.hasMerchantReturnPolicy);assert.ok(product.image&&new URL(product.image).protocol==='https:');
    const selection=resolvePrintSelection(row.offer.url,page.selection);
    assert.equal(selection.offer.id,row.offer.id);assert.equal(selection.offer.productKey,row.offer.productKey);
    assert.equal(selection.offer.price,row.offer.price);
    if(row.offer.availability==='in_stock') {
      assert.equal(selection.status,'selected');
      const item=selectedCartItem(page.selection,row.offer.productKey,row.entry.image);
      const expected=buildCartItem(row.entry.offer.product,row.entry.image);
      for(const key of commercialFields)assert.equal(item[key],expected[key],row.offer.id+' cart '+key);
      inStock++;
    } else {assert.equal(selection.status,'sold-out');assert.throws(()=>selectedCartItem(page.selection,row.offer.productKey,row.entry.image));outOfStock++;}
    assert.ok(!row.offer.url.includes('/print/'));
    assert.equal(resolvePrintSelection(row.group.canonicalUrl,page.selection).status,'ordinary');eligibleValidated++;
  }
  for(const item of items) {
    const row=catalog.byOfferId.get(item['g:id']);assert.ok(row,'Feed contains an ineligible offer');
    assert.equal(item['g:link'],row.offer.url);assert.equal(item['g:price'],row.offer.price.toFixed(2)+' '+row.offer.currency);
    assert.equal(item['g:availability'],row.offer.availability);assert.equal(item['g:item_group_id'],row.offer.groupId);
    assert.ok(!excludedMerchantPath(new URL(item['g:link']).pathname));
  }
  const rules=fs.readFileSync(path.join(directory,'_redirects'),'utf8').split(/\r?\n/).map(line=>line.trim().split(/\s+/))
    .filter(parts=>parts.length>=3&&!parts[0].startsWith('#')&&parts[0].includes('/print/'))
    .map(([from,to,status])=>({from,to,status:Number(status.replace('!',''))}));
  for(const [old,target] of catalog.legacyPaths) {
    assert.equal(fs.existsSync(path.join(directory,old,'index.html')),false,'Redundant physical variant still generated');
    const match=matchMerchantRedirect(old,rules);assert.ok(match,'Missing old-route pattern '+old);assert.equal(match.status,301);assert.equal(match.target,target);
    const attributed=new URL(legacyMerchantTarget(old+'?utm_source=google&gclid=check',routing));
    assert.equal(attributed.pathname,new URL(target).pathname);assert.equal(attributed.searchParams.get('print'),new URL(target).searchParams.get('print'));
    assert.equal(attributed.searchParams.get('utm_source'),'google');assert.equal(attributed.searchParams.get('gclid'),'check');
  }
  const legacy=JSON.parse(fs.readFileSync(path.join(root,'src/data/commerce/legacySketchPaths.generated.json'))).paths;
  for(const old of legacy) {
    const target=legacyMerchantTarget(old+'?utm_source=google',routing);
    if(!target){assert.ok(fs.readFileSync(path.join(directory,'_redirects'),'utf8').includes(old+' /410.html 410!'),'Removed artwork must have an explicit 410 rule: '+old);continue;}
    assert.ok(!new URL(target).pathname.endsWith('-sketch'));
    const file=path.join(directory,new URL(target).pathname,'index.html');assert.ok(fs.existsSync(file),'Legacy Sketch redirect target missing: '+old);
  }
  const sitemaps=fs.readdirSync(directory).filter(file=>/sitemap.*\.xml$/.test(file));
  for(const file of sitemaps) {
    const xml=fs.readFileSync(path.join(directory,file),'utf8');
    for(const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const url=new URL(match[1].replaceAll('&amp;','&'));assert.ok(!url.pathname.includes('/print/'));assert.ok(!/\/i-[A-Za-z0-9]+-sketch$/.test(url.pathname));
      const id=url.pathname.match(/\/(i-[A-Za-z0-9]+)$/)?.[1];
      if(id&&!excludedMerchantPath(url.pathname)&&catalog.byImageId.has(id))assert.equal(url.href,catalog.byImageId.get(id).canonicalUrl,'Noncanonical artwork sitemap entry');
    }
  }
  const report={checkedAt:new Date().toISOString(),passed:true,mode:'shared',publishedFeedOffers:items.length,
    eligibleValidated,inStock,outOfStock,canonicalGroups:compiled.size,canonicalHtmlBytes:totalBytes,
    commercialHtmlSha256:fingerprintMerchantChapters(compiled),
    ...feedIntegrity,expeditionOffers:0,archiveOffers:0,
    printRedirectsValidated:catalog.legacyPaths.size,redirectRules:rules.length,legacySketchRedirectsValidated:legacy.length,
    sitemapsValidated:sitemaps.length,seconds:(performance.now()-started)/1000,
    coverage:'Every eligible variant checked against actual initial HTML, serialized hydration selection, structured data, URL resolution and actual cart builder. Browser hydration/analytics have separate representative checks.'};
  fs.writeFileSync(path.join(root,'.netlify/merchant-catalog-validation.json'),JSON.stringify(report,null,2)+'\n');
  console.log('[merchant-catalog-validation] '+JSON.stringify(report));return report;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))validateFullMerchant();
