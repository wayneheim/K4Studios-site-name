import {preferredNativeNarrativePath} from '../../src/utils/nativeNarrativeRoutes.mjs';
const validId=/^i-[A-Za-z0-9]+$/;
const publicGallery=path=>/^\/(?:Galleries|Other\/(?:Archive|K4-Select-Series))(?:\/|$)/.test(path);
export function buildArtworkRoutes(galleries,history={routesById:{}}) {
 const current=new Map(),routesById={},byId={},moved=[],gone=[];
 for(const [gallery,images]of Object.entries(galleries))if(publicGallery(gallery))for(const image of images){
  if(!validId.test(image.id)||image.id==='i-k4studios'||!['show','normal'].includes(String(image.visibility??'').trim().toLowerCase())||image.hidden===true||image.show===false)continue;
  if(!current.has(image.id))current.set(image.id,new Set());
  current.get(image.id).add(gallery.replace(/\/$/,'')+'/'+image.id);
 }
 for(const id of [...new Set([...Object.keys(history.routesById||{}),...current.keys()])].sort()){
  const paths=[...(current.get(id)||[])].sort(),previous=history.routesById?.[id]||[];
  // Preserve a still-valid destination; otherwise choose a current curated
  // chapter before Archive. Merchant family canonicals remain authoritative.
  const active=paths.filter(p=>!p.startsWith('/Other/Archive/'));
  const candidates=active.length?active:paths;
  const canonical=preferredNativeNarrativePath(candidates)||previous.find(p=>candidates.includes(p))||candidates[0]||null;
  routesById[id]=[...new Set([...previous,...paths])].sort();
  if(paths.length)byId[id]={canonical,paths,archived:active.length===0};
  for(const from of previous)if(!paths.includes(from)){
   if(canonical)moved.push({id,from,to:canonical,archived:active.length===0});
   else gone.push({id,from});
  }
 }
 return {version:1,byId,moved,gone,history:{...history,version:1,routesById}};
}
export function artworkRedirectRules(routes,merchantRouting={canonicalById:{}}){
 const rules=[];
 for(const row of routes.moved){
  const target='https://www.k4studios.com'+(merchantRouting.canonicalById[row.id]||row.to);
  rules.push(`${row.from}/print/:variant ${target}?print=:variant 301!`,`${row.from}-sketch ${target}?print=sketch-5x7-pearl 301!`,`${row.from} ${target} 301!`);
 }
 for(const row of routes.gone)rules.push(`${row.from}/print/:variant /410.html 410!`,`${row.from}-sketch /410.html 410!`,`${row.from} /410.html 410!`);
 return rules;
}
