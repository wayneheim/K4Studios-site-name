import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {XMLParser,XMLBuilder} from 'fast-xml-parser';
import {getSharedMerchantCatalog,excludedMerchantPath,sharedMerchantEnabled} from '../../src/data/commerce/sharedCatalog.server.js';
import {legacyMerchantTarget} from '../../src/lib/commerce/merchantRedirects.mjs';
import {artworkRedirectRules} from './artwork-routes.mjs';
const parser=new XMLParser({ignoreAttributes:false,parseTagValue:false});
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const START='# BEGIN SHARED MERCHANT REDIRECTS',END='# END SHARED MERCHANT REDIRECTS';
const xml=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
export function prepareMerchantReleaseInputs({root=process.cwd(),mode=sharedMerchantEnabled()?'shared':'legacy',refreshCommercialData=false}={}) {
  assert.ok(['shared','legacy'].includes(mode));
  const catalog=getSharedMerchantCatalog(),feedFile=path.join(root,'public/google-merchant-feed.xml');
  const before=fs.readFileSync(feedFile,'utf8'),feed=parser.parse(before),items=[feed.rss.channel.item].flat();
  const changes=[],retired=[];
  for(const item of items) {
    const row=catalog.byOfferId.get(item['g:id']);
    if(!row) {
      if(!refreshCommercialData)throw Error('Published Merchant offer no longer eligible: '+item['g:id']);
      retired.push(item['g:id']);continue;
    }
    assert.ok(!excludedMerchantPath(row.entry.galleryPath));
    const expected={'g:price':row.offer.price.toFixed(2)+' '+row.offer.currency,'g:availability':row.offer.availability,'g:item_group_id':row.offer.groupId};
    for(const [key,value] of Object.entries(expected)) {
      if(refreshCommercialData)item[key]=value;
      else assert.equal(item[key],value,'Commercial data drift blocks migration: '+item['g:id']+' '+key);
    }
    const target=mode==='shared'?row.offer.url:row.entry.offer.link;
    changes.push({id:item['g:id'],groupId:item['g:item_group_id'],before:item['g:link'],after:target,
      productKey:row.offer.productKey,price:item['g:price'],availability:item['g:availability'],canonical:row.group.canonicalUrl});
    item['g:link']=target;
  }
  feed.rss.channel.item=items.filter(item=>!retired.includes(item['g:id']));
  const output=new XMLBuilder({ignoreAttributes:false,format:true}).build(feed);
  const routing={mode,enabled:mode==='shared'||process.env.K4_MERCHANT_QUERY_COMPAT==='1',canonicalById:{},defaultPrintById:{}};
  const artworkRoutes=JSON.parse(fs.readFileSync(path.join(root,'src/data/artworkRoutes.generated.json')));
  routing.retiredById={};
  for(const row of artworkRoutes.moved)if(row.archived)routing.retiredById[row.id]=row.to;
  for(const row of artworkRoutes.gone)routing.retiredById[row.id]=null;
  for(const [id,group] of catalog.byImageId)routing.canonicalById[id]=new URL(group.canonicalUrl).pathname;
  for(const row of catalog.byOfferId.values())if(row.offer.seriesKey==='engrained'&&row.entry.image.id!==row.group.imageId)
    routing.defaultPrintById[row.entry.image.id]=row.offer.productKey;
  const rules=[],exceptions=new Map(),galleries=new Set();
  for(const row of catalog.byOfferId.values()) {
    const old=new URL(row.entry.offer.link),canonical=new URL(row.group.canonicalUrl);
    galleries.add(row.entry.galleryPath);
    if(old.pathname.replace(/\/print\/[^/]+$/,'')!==canonical.pathname)
      exceptions.set(row.entry.chapterUrl,canonical.pathname);
  }
  // A bounded set of linked wood-family exceptions precedes gallery patterns.
  for(const [old,target] of exceptions)rules.push(`${new URL(old).pathname}/print/:variant https://www.k4studios.com${target}?print=:variant 301!`);
  for(const gallery of [...galleries].sort())rules.push(`${gallery}/:imageId/print/:variant https://www.k4studios.com${gallery}/:imageId?print=:variant 301!`);
  const redirectFile=path.join(root,'public/_redirects');
  let redirects=fs.readFileSync(redirectFile,'utf8');
  const moveStart='# BEGIN ARTWORK MOVE REDIRECTS',moveEnd='# END ARTWORK MOVE REDIRECTS';
  const moveIndex=redirects.indexOf(moveStart);if(moveIndex>=0){const end=redirects.indexOf(moveEnd,moveIndex);assert.ok(end>=0);redirects=redirects.slice(0,moveIndex)+redirects.slice(end+moveEnd.length);}
  const previous=redirects.indexOf(START);if(previous>=0){const end=redirects.indexOf(END,previous);assert.ok(end>=0);redirects=redirects.slice(0,previous)+redirects.slice(end+END.length);}
  if(mode==='shared')redirects=START+'\n'+rules.join('\n')+'\n'+END+'\n'+redirects.trimStart();
  const moveRules=artworkRedirectRules(artworkRoutes,routing);
  redirects=moveStart+'\n'+moveRules.join('\n')+'\n'+moveEnd+'\n'+redirects.trimStart();
  const revisionsFile=path.join(root,'public/merchant-catalog-revisions.json');
  const previousRevisions=fs.existsSync(revisionsFile)?JSON.parse(fs.readFileSync(revisionsFile,'utf8')):{};
  const revisions={},now=new Date().toISOString();
  for(const group of catalog.groups.values()) {
    const hash=sha(JSON.stringify(group.schema));revisions[group.groupId]={hash,lastmod:previousRevisions[group.groupId]?.hash===hash?previousRevisions[group.groupId].lastmod:now};
  }
  const locations=mode==='shared'?[...catalog.groups.values()].map(group=>({url:group.canonicalUrl,lastmod:revisions[group.groupId].lastmod}))
    :changes.map(row=>({url:row.after,lastmod:now}));
  const sitemap='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+locations.map(row=>`  <url><loc>${xml(row.url)}</loc><lastmod>${row.lastmod}</lastmod></url>`).join('\n')+'\n</urlset>\n';
  fs.writeFileSync(feedFile,output);fs.writeFileSync(redirectFile,redirects);
  fs.writeFileSync(path.join(root,'public/product-sitemap.xml'),sitemap);
  fs.writeFileSync(revisionsFile,JSON.stringify(revisions)+'\n');
  fs.writeFileSync(path.join(root,'public/merchant-canonical-paths.json'),JSON.stringify(routing)+'\n');
  fs.writeFileSync(path.join(root,'netlify/edge-functions/_shared/merchantRouting.generated.js'),'// Generated from current authoritative product data.\nexport default '+JSON.stringify(routing)+';\n');
  const report={mode,generatedAt:now,baselineFeedSha256:sha(before),feedSha256:sha(output),feedOffers:feed.rss.channel.item.length,
    eligibleCatalogOffers:catalog.byOfferId.size,canonicalGroups:catalog.groups.size,unpublishedEligibleOffers:catalog.byOfferId.size-items.length,
    patternRules:galleries.size,linkedFamilyExceptions:exceptions.size,legacySketchPattern:'Existing edge regex; direct canonical query target; no new function or route.',
    commercialDataRefreshed:refreshCommercialData,retired,changes};
  fs.writeFileSync(path.join(root,'public/merchant-release.json'),JSON.stringify({...report,changes:undefined})+'\n');
  fs.mkdirSync(path.join(root,'.netlify'),{recursive:true});fs.writeFileSync(path.join(root,'.netlify/merchant-release-inputs.json'),JSON.stringify(report,null,2)+'\n');
  // Validate direct target computation before any build/deploy can proceed.
  for(const row of catalog.byOfferId.values())assert.equal(legacyMerchantTarget(row.entry.offer.link,routing),row.offer.url);
  console.log('[merchant-release] '+mode+'; '+report.feedOffers+' existing IDs; '+report.eligibleCatalogOffers+' eligible variants; '+rules.length+' pattern/exception rules.');
  return report;
}
