import fs from 'node:fs';
import {RELEASE_DATA_PATHS} from '../../cloudflare-worker/src/images/release-purge.js';

export function getReleaseDataUrls() {
  const origin = 'https://www.k4studios.com';
  const paths = RELEASE_DATA_PATHS;
  const worker = fs.readFileSync(new URL('../../cloudflare-worker/k4-image-proxy.js', import.meta.url), 'utf8');
  // The Worker requests versioned URLs. Purging only the bare filenames leaves
  // those separate CDN entries pointing at older data after a site release.
  const versioned = [...worker.matchAll(/^const (?:MANIFEST_URL|IMAGE_ID_MAP_URL) = "([^"]+)";/gm)]
    .map(match => match[1]);
  if (versioned.length !== 2 || versioned.some(url => new URL(url).origin !== origin)) {
    throw new Error('Cannot identify the image proxy public data URLs for cache purge.');
  }
  const publisher=fs.readFileSync(new URL('../../cloudflare-worker/src/images/cloud/worker.js',import.meta.url),'utf8');
  const catalogRevision=publisher.match(/const CATALOG_LOADER_REVISION='([^']+)'/)?.[1];
  if(!catalogRevision)throw Error('Cannot identify the publisher catalog cache URL');
  const publisherCatalog=origin+'/image-delivery-catalog.json?catalog='+encodeURIComponent(catalogRevision);
  return [...new Set([...paths.map(path => origin + path), ...versioned,publisherCatalog])];
}
