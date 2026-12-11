import builtImageIdMap from '../../src/data/imageIdMap.json' with {type:'json'};
import collectionViews from './_shared/collectionStaticViews.generated.js';
import { legacyNativeNarrativeTarget } from '../../src/utils/nativeNarrativeRoutes.mjs';
import expeditionPages from './_shared/expeditionStaticPages.generated.js';
import merchantRouting from './_shared/merchantRouting.generated.js';
import {legacyMerchantTarget} from '../../src/lib/commerce/merchantRedirects.mjs';
import expeditionRegistry from '../../src/data/Other/Expeditions/registry.json' with {type:'json'};
const imageIdMap: Record<string, string[] | string> = builtImageIdMap;
const buildOnlyExpeditions=new Set(expeditionRegistry.filter(expedition=>expedition.refreshIntegration==='pending').map(expedition=>expedition.slug));

type ExpeditionRevision = {revision:string;pages:Record<string,number>;galleries?:Record<string,string>};
let expeditionRevision: ExpeditionRevision | null = null;
let expeditionRevisionExpires = 0;
let expeditionRevisionLoading: Promise<ExpeditionRevision|null> | null = null;
const expeditionFiles = new Map<string,{body:ArrayBuffer;type:string;expires:number}>();
async function expeditionSnapshotResponse(key:string):Promise<Response|null> {
  const saved=expeditionFiles.get(key);
  const policy='public, max-age=0, s-maxage=60, must-revalidate';
  if(saved && Date.now()<saved.expires)return new Response(saved.body.slice(0),{headers:{'Content-Type':saved.type,'Cache-Control':policy}});
  try{
    const response=await fetch('https://expeditions-live.k4studios.com/'+key,{signal:AbortSignal.timeout(4000)});
    if(!response.ok)return null;
    const body=await response.arrayBuffer(),type=response.headers.get('content-type')||'application/octet-stream';
    // Bounded delivery cache only: the HTML/data was already published in R2.
    if(expeditionFiles.size>=100)expeditionFiles.delete(expeditionFiles.keys().next().value!);
    expeditionFiles.set(key,{body,type,expires:Date.now()+60000});
    return new Response(body.slice(0),{headers:{'Content-Type':type,'Cache-Control':policy}});
  }catch{return null;}
}
async function getExpeditionRevision(): Promise<ExpeditionRevision|null> {
  if (expeditionRevision && Date.now() < expeditionRevisionExpires) return expeditionRevision;
  if (!expeditionRevisionLoading) expeditionRevisionLoading = (async () => {
    try {
      const response = await fetch('https://expeditions-live.k4studios.com/revision.json', {signal:AbortSignal.timeout(4000)});
      if (!response.ok) return expeditionRevision;
      const next = await response.json() as ExpeditionRevision;
      if (!/^[a-f0-9]{20}$/.test(next.revision) || !next.pages || Object.values(next.pages).some(count=>!Number.isInteger(count)||count<1)) return expeditionRevision;
      expeditionRevision = next;
      // Honor shared-cache Age rather than stacking another full minute.
      expeditionRevisionExpires = Date.now() + Math.max(1,60-(Number(response.headers.get('age'))||0))*1000;
    } catch { /* Retain the complete previous revision on an upstream outage. */ }
    return expeditionRevision;
  })().finally(()=>{expeditionRevisionLoading=null;});
  return expeditionRevisionLoading;
}

function normalizePath(pathname: string): string {
  if (!pathname) return '';
  const trimmed = String(pathname).trim();
  if (!trimmed) return '';
  return trimmed.length > 1 ? trimmed.replace(/\/+$/g, '') : trimmed;
}

const LEGACY_PHOTOGRAPHY_GALLERY_PREFIXES: Array<[string, string]> = [
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/WWII-Themed-Fine-Art-Photography/Men-and-Machines-Fine-Art-Photography/Men-and-Machines-Black-and-White', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/Machines/Black-White'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/WWII-Themed-Fine-Art-Photography/Men-and-Machines-Fine-Art-Photography/Men-and-Machines', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/Machines/Color'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/WWII-Themed-Fine-Art-Photography/Men-and-Machines-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/Machines'],
  ['/Photography-Galleries/Painterly-Photography/Facing-History-Photography/WWII-Themed-Fine-Art-Photography/Men-and-Machines-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/Machines'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/WWII-Themed-Fine-Art-Photography/Art-of-War-Fine-Art-Photography/The-Art-of-War-WWII-Reenactment-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/War'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/WWII-Themed-Fine-Art-Photography/Art-of-War-Fine-Art-Photography/Art-of-War-Archive', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/War'],
  ['/Photography-Galleries/Painterly-Photography/Facing-History-Photography/WWII-Themed-Fine-Art-Photography/Art-of-War-Fine-Art-Photography/Art-of-War-Archive', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/War'],
  ['/Photography-Galleries/Painterly-Photography/Facing-History-Photography/WWII-Themed-Fine-Art-Photography/Art-of-War-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/War'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/WWII-Themed-Fine-Art-Photography/Art-of-War-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/War'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/WWII-Themed-Fine-Art-Photography/WWII-Fine-Art-Portrait-Photography/World-War-II-Black-and-White', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/Portraits/Black-White'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/WWII-Themed-Fine-Art-Photography/WWII-Fine-Art-Portrait-Photography/WWII-Fine-Art-Portraits', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/Portraits/Color'],
  ['/Photography-Galleries/Painterly-Photography/Fine-Art-Portraits/WWII-Themed-Fine-Art-Photography/Men-and-Machines/Men-and-Machines-Black-and-White', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII/Machines/Black-White'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/WWII-Themed-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII'],
  ['/Photography-Galleries/Painterly-Photography/Facing-History-Photography/WWII-Themed-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/WWII'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/Civil-War-Portrait-Fine-Art-Photography/Civil-War-Themed-Color-Fine-Art-Photographs', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Civil-War-Portraits/Color'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/Civil-War-Portrait-Fine-Art-Photography/Civil-War-Themed-BW-Fine-Art-Photographs', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Civil-War-Portraits/Black-White'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/Civil-War-Portrait-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Civil-War-Portraits'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/Roaring-20s-Themed-Fine-Art-Portrait-Photography/Roaring-20s-Themed-Color-Fine-Art-Photographs', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Roaring-20s-Portraits/Color'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/Roaring-20s-Themed-Fine-Art-Portrait-Photography/Roaring-20s-Themed-BW-Fine-Art-Photographs', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Roaring-20s-Portraits/Black-White'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/Roaring-20s-Themed-Fine-Art-Portrait-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Roaring-20s-Portraits'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/Western-Themed-Fine-Art-Photography/Western-BW-Portrait-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Black-White'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/Western-Themed-Fine-Art-Photography/Western-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography/Western-Themed-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West'],
  ['/Photography-Galleries/Painterly-Photography/Historical-Themed-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Facing-History'],
  ['/Photography-Galleries/Painterly-Photography/Transportation-Themed-Fine-Art-Photography/Transportation-Trains-Color', '/Galleries/Painterly-Fine-Art-Photography/Transportation/Trains-Color'],
  ['/Photography-Galleries/Painterly-Photography/Transportation-Themed-Fine-Art-Photography/Transportation-Trains-BW', '/Galleries/Painterly-Fine-Art-Photography/Transportation/Trains-Black-White'],
  ['/Photography-Galleries/Painterly-Photography/Transportation-Themed-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Transportation'],
  ['/Photography-Galleries/Painterly-Photography/Miscellaneous-Fine-Art-Photography/Portraits-Painterly', '/Galleries/Painterly-Fine-Art-Photography/Miscellaneous/Portraits'],
  ['/Photography-Galleries/Painterly-Photography/Painterly-Landscape-Fine-Art-Photography', '/Galleries/Painterly-Fine-Art-Photography/Landscapes'],
  ['/Photography-Galleries/Painterly-Photography', '/Galleries/Painterly-Fine-Art-Photography'],
  ['/Photography-Galleries/Traditional-Photos/Landscapes-Gallery/Location/Landscapes-International/The-Faroe-Islands', '/Galleries/Fine-Art-Photography/Landscapes/By-Location/International/The-Faroe-Islands'],
  ['/Photography-Galleries/Traditional-Photos/Landscapes-Gallery/Location/Landscapes-Northeast/North-East', '/Galleries/Fine-Art-Photography/Landscapes/By-Location/Northeast/Gallery'],
  ['/Photography-Galleries/Fine-Art-Photography/Landscapes-Gallery/Location/Landscapes-Northeast/North-East', '/Galleries/Fine-Art-Photography/Landscapes/By-Location/Northeast/Gallery'],
  ['/Photography-Galleries/Fine-Art-Photography/Landscapes-Gallery/Location', '/Galleries/Fine-Art-Photography/Landscapes/By-Location'],
  ['/Photography-Galleries/Traditional-Photos/Landscapes-Gallery', '/Galleries/Fine-Art-Photography/Landscapes'],
  ['/Photography-Galleries/Traditional-Photos/Portraits-and-People-Fine-Art-Photography', '/Galleries/Fine-Art-Photography/Portraits'],
  ['/Photography-Galleries/Traditional-Photos/Transportation-Themed-Fine-Art-Photography', '/Galleries/Fine-Art-Photography/Transportation'],
  ['/Photography-Galleries/Traditional-Photos', '/Galleries/Fine-Art-Photography'],
  ['/Photography-Galleries', '/Galleries']
].sort((a, b) => b[0].length - a[0].length);

function getLegacyPhotographyGalleryRedirect(pathname: string): string {
  const normalized = normalizePath(pathname);
  const lower = normalized.toLowerCase();
  for (const [legacyPrefix, target] of LEGACY_PHOTOGRAPHY_GALLERY_PREFIXES) {
    const legacyLower = legacyPrefix.toLowerCase();
    if (lower === legacyLower || lower.startsWith(`${legacyLower}/`)) {
      return target;
    }
  }
  return '';
}

function extractImageId(pathname: string): string {
  const match = normalizePath(pathname).match(/\/(i-[A-Za-z0-9-]+)(?:\/[A-Z])?$/);
  return match ? match[1] : '';
}

function getParentGalleryPath(pathname: string): string {
  let normalized = normalizePath(pathname);
  normalized = normalized.replace(/\/(i-[A-Za-z0-9-]+)\/[A-Z]$/, '/$1');
  return normalized.replace(/\/[iI]-[A-Za-z0-9-]+$/, '');
}

function isThemeFilteredGalleryView(url: URL): boolean {
  return url.searchParams.has('theme');
}

function isHtmlResponse(response: Response): boolean {
  return (response.headers.get('content-type') || '').toLowerCase().includes('text/html');
}

async function addThemeFilteredGalleryNoindex(response: Response): Promise<Response> {
  if (!isHtmlResponse(response)) return response;

  const html = await response.text();
  const robotsMeta = '<meta name="robots" content="noindex, follow">';
  const nextHeaders = new Headers(response.headers);
  nextHeaders.set('X-Robots-Tag', 'noindex, follow');

  let body = html;
  if (/<meta\s+name=["']robots["'][^>]*>/i.test(body)) {
    body = body.replace(/<meta\s+name=["']robots["'][^>]*>/i, robotsMeta);
  } else {
    body = body.replace(/<head([^>]*)>/i, `<head$1>${robotsMeta}`);
  }

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  });
}

function findMatchingGalleryPath(requestedPath: string, candidates: string[]): string {
  const requestedGalleryPath = normalizePath(getParentGalleryPath(requestedPath)).toLowerCase();
  if (!requestedGalleryPath) return '';

  return candidates.find((candidate) => {
    return normalizePath(String(candidate || '')).toLowerCase() === requestedGalleryPath;
  }) || '';
}

function pickCanonicalGalleryPath(requestedPath: string, candidates: string[]): string {
  if (!Array.isArray(candidates) || candidates.length === 0) return '';
  if (candidates.length === 1) return candidates[0];

  const requestedLower = String(requestedPath || '').toLowerCase();
  const matchedByType = candidates.find((candidate) => {
    const candidateLower = String(candidate || '').toLowerCase();
    if (requestedLower.includes('/painterly-fine-art-photography/') && candidateLower.includes('/painterly-fine-art-photography/')) {
      return true;
    }
    if (
      requestedLower.includes('/fine-art-photography/') &&
      !requestedLower.includes('/painterly-fine-art-photography/') &&
      candidateLower.includes('/fine-art-photography/') &&
      !candidateLower.includes('/painterly-fine-art-photography/')
    ) {
      return true;
    }
    return false;
  });

  if (matchedByType) return matchedByType;

  const painterlyPreferred = candidates.find((candidate) => {
    return String(candidate || '').toLowerCase().includes('/painterly-fine-art-photography/');
  });

  return painterlyPreferred || candidates[0];
}

async function smart404Edge(request: Request, context: { next: () => Promise<Response> }) {
  const url = new URL(request.url);
  // A matching Edge Function can shadow the CDN's host redirect. Enforce the
  // same canonical host here without excluding production from this handler.
  if (url.hostname === 'k4studios.netlify.app') {
    url.protocol = 'https:';
    url.host = 'www.k4studios.com';
    return new Response(null, {status:301, headers:{
      Location:url.href,
      'Cache-Control':'public, max-age=86400',
    }});
  }
  const pathname = normalizePath(url.pathname);
  // Netlify Dev must preview the current Astro source and its local assets.
  // Published snapshots reference immutable production bundles, whose CORS
  // policy and contents are not suitable for localhost development.
  const useLiveExpeditionSnapshots = !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (pathname.startsWith('/internal/merchant-sketch')) {
    return new Response('Gone', {status:410, headers:{'X-Robots-Tag':'noindex'}});
  }
  const shouldNoindexThemeFilteredView =
    request.method === 'GET' &&
    isThemeFilteredGalleryView(url) &&
    !extractImageId(pathname);

  if (!/^\/(?:Galleries|galleries|Other|other|Photography-Galleries)\//.test(pathname)) {
    return context.next();
  }

  // Retired theme entrances now have physical Native American collections.
  // This only returns a redirect; it performs no lookup or serverless render.
  const nativeNarrativeTarget = legacyNativeNarrativeTarget(url.href);
  if (nativeNarrativeTarget) {
    const target = new URL(url.href);
    target.pathname = nativeNarrativeTarget;
    target.searchParams.delete('theme');
    target.searchParams.delete('view');
    return new Response(null, {status:301, headers:{Location:target.href, 'Cache-Control':'public, max-age=86400'}});
  }

  // The Merchant replacement is serving. Retire all legacy Sketch renderers.
  const retiredMerchantId=pathname.match(/\/(i-[A-Za-z0-9]+)(?:-sketch|\/print\/[^/]+)$/i)?.[1];
  if(retiredMerchantId&&Object.hasOwn(merchantRouting.retiredById||{},retiredMerchantId)&&merchantRouting.retiredById[retiredMerchantId]===null){
    return new Response('Gone',{status:410,headers:{'X-Robots-Tag':'noindex','Cache-Control':'public, max-age=86400'}});
  }
  if(merchantRouting.mode==='shared'&&/\/i-[A-Za-z0-9]+\/print\/[^/]+$/i.test(pathname)) {
    if(!['GET','HEAD'].includes(request.method))return new Response('Method Not Allowed',{status:405,headers:{Allow:'GET, HEAD'}});
    const target=legacyMerchantTarget(request.url,merchantRouting);
    if(target)return new Response(null,{status:301,headers:{Location:target,'Cache-Control':'public, max-age=86400'}});
  }
  if (/\/i-[A-Za-z0-9]+-sketch$/i.test(pathname)) {
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response('Method Not Allowed', {status:405, headers:{Allow:'GET, HEAD'}});
    }
    const target = new URL(request.url);
    if(merchantRouting.enabled) {
      const destination=legacyMerchantTarget(request.url,merchantRouting);
      return new Response(null,{status:301,headers:{Location:destination,'Cache-Control':'public, max-age=86400'}});
    }
    target.pathname = pathname.replace(/-sketch$/i, '');
    return Response.redirect(target, 301);
  }

  if (useLiveExpeditionSnapshots && (pathname === '/Other/Expeditions/revision.json' || pathname === '/Other/Expeditions/status.json')) {
    const response=await expeditionSnapshotResponse(pathname.split('/').at(-1)!);
    return response||new Response('Temporarily unavailable',{status:503,headers:{'Cache-Control':'no-store'}});
  }
  const livePath = pathname.match(/^\/Other\/Expeditions(?:\/([^/]+)(?:\/pages\/(\d+))?)?$/);
  // New conversions remain on saved build HTML until refresh integration is
  // separately approved. Show their cards on the saved index as well.
  if (useLiveExpeditionSnapshots && livePath && !['echoes-api-test'].includes(livePath[1])
    && !(livePath[1] ? buildOnlyExpeditions.has(livePath[1]) : buildOnlyExpeditions.size>0)) {
    const revision = await getExpeditionRevision();
    if (revision) {
      const slug = livePath[1];
      if (!slug || revision.pages[slug]) {
        const requested = Number.parseInt(url.searchParams.get('page') || livePath[2] || '1',10);
        const page = slug ? Math.min(Math.max(1,Number.isFinite(requested)?requested:1),revision.pages[slug]) : 1;
        const resource = 'Other/Expeditions'+(slug?'/'+slug+(page>1?'/pages/'+page:''):'')+'/index.html';
        const selectedRevision = slug ? revision.galleries?.[slug] || revision.revision : revision.revision;
        if (!/^[a-f0-9]{20}$/.test(selectedRevision)) return;
        const response=await expeditionSnapshotResponse('revisions/'+selectedRevision+'/'+resource);
        if(response)return response;
      }
    }
    // If a cold edge cannot reach the publisher, retain the complete build snapshot.
  }

  const expeditionSlug = pathname.match(/^\/Other\/Expeditions\/([^/]+)$/)?.[1];
  const pageCount = expeditionSlug ? expeditionPages[expeditionSlug as keyof typeof expeditionPages] : 0;
  const requestedPage = Number.parseInt(url.searchParams.get('page') || '1', 10);
  if (pageCount && requestedPage > 1) {
    const target = new URL(request.url);
    target.pathname = pathname + '/pages/' + Math.min(requestedPage, pageCount);
    target.search = '';
    return target;
  }

  // Preserve existing query links using saved HTML, with no serverless render.
  const collection = collectionViews.routes[pathname as keyof typeof collectionViews.routes];
  const theme = url.searchParams.get('theme');
  // The retired Narrative Chase selection clears to the physical /all page.
  if (collection && theme === 'the-chase' && pathname === '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color/all') {
    const target = new URL(request.url);
    target.searchParams.delete('theme');
    return target;
  }
  if (collection && theme) {
    const target = new URL(request.url);
    target.pathname = pathname + '/themes/' + (collection.themes.includes(theme) ? theme : '__empty');
    target.search = '';
    return target;
  }
  if (/\/all\/themes\//.test(pathname)) {
    const split = pathname.lastIndexOf('/themes/');
    const base = pathname.slice(0, split);
    const saved = collectionViews.routes[base as keyof typeof collectionViews.routes];
    const selected = pathname.slice(split + 8);
    if (!saved || (selected !== '__empty' && !saved.themes.includes(selected))) {
      return new Response('Not Found', {status:404, headers:{'X-Robots-Tag':'noindex'}});
    }
    return addThemeFilteredGalleryNoindex(await context.next());
  }

  const imageId = extractImageId(pathname);
  if (!imageId) {
    const legacyRedirect = getLegacyPhotographyGalleryRedirect(pathname);
    if (legacyRedirect) {
      return Response.redirect(`${url.origin}${legacyRedirect}${url.search}`, 301);
    }

    const response = await context.next();
    return shouldNoindexThemeFilteredView ? addThemeFilteredGalleryNoindex(response) : response;
  }

  try {
    const rawPaths = imageIdMap[imageId];
    if (!rawPaths) {
      const response = await context.next();
      return shouldNoindexThemeFilteredView ? addThemeFilteredGalleryNoindex(response) : response;
    }

    const canonicalPaths = (Array.isArray(rawPaths) ? rawPaths : [rawPaths])
      .map((candidate) => normalizePath(String(candidate || '')))
      .filter(Boolean);
    if (canonicalPaths.length === 0) {
      const response = await context.next();
      return shouldNoindexThemeFilteredView ? addThemeFilteredGalleryNoindex(response) : response;
    }

    const matchingGalleryPath = findMatchingGalleryPath(pathname, canonicalPaths);
    if (matchingGalleryPath) {
      const canonicalUrlPath = `${matchingGalleryPath}/${imageId}`;
      if (canonicalUrlPath.toLowerCase() !== pathname.toLowerCase()) {
        return Response.redirect(`${url.origin}${canonicalUrlPath}${url.search}`, 301);
      }

      const response = await context.next();
      return shouldNoindexThemeFilteredView ? addThemeFilteredGalleryNoindex(response) : response;
    }

    const canonicalGalleryPath = pickCanonicalGalleryPath(pathname, canonicalPaths);
    if (!canonicalGalleryPath) {
      const response = await context.next();
      return shouldNoindexThemeFilteredView ? addThemeFilteredGalleryNoindex(response) : response;
    }

    const canonicalUrlPath = `${canonicalGalleryPath}/${imageId}`;
    if (canonicalUrlPath.toLowerCase() === pathname.toLowerCase()) {
      const response = await context.next();
      return shouldNoindexThemeFilteredView ? addThemeFilteredGalleryNoindex(response) : response;
    }

    return Response.redirect(`${url.origin}${canonicalUrlPath}${url.search}`, 301);
  } catch (_error) {
    const response = await context.next();
    return shouldNoindexThemeFilteredView ? addThemeFilteredGalleryNoindex(response) : response;
  }
}

// Preserve query-specific gallery and pagination responses while retaining
// every response's Cache-Control policy.
export default async function(request: Request, context: { next: () => Promise<Response> }) {
  const result = await smart404Edge(request, context);
  if (!(result instanceof Response)) return result;
  const response = new Response(result.body, result);
  const vary = response.headers.get('Netlify-Vary');
  response.headers.set('Netlify-Vary', vary ? vary + ', query' : 'query');
  return response;
}
