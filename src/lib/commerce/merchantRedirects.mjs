// Pure pattern matching shared by build audits and the existing edge handler.
export function legacyMerchantTarget(value,routing) {
  const url=new URL(value,'https://www.k4studios.com');
  const print=url.pathname.match(/^(.*\/(i-[A-Za-z0-9]+))\/print\/([^/]+)\/?$/);
  const sketch=url.pathname.match(/^(.*\/(i-[A-Za-z0-9]+))-sketch\/?$/i);
  if(!print&&!sketch)return null;
  const match=print||sketch,id=match[2];
  if(Object.hasOwn(routing.retiredById||{},id)&&routing.retiredById[id]===null)return null;
  const pathname=routing.canonicalById[id]||routing.retiredById?.[id]||match[1];
  url.pathname=pathname;
  url.protocol='https:';url.host='www.k4studios.com';
  let key='sketch-5x7-pearl';
  if(print) {try{key=decodeURIComponent(print[3]);}catch{return null;}}
  url.searchParams.set('print',key);
  return url.href;
}
export function canonicalMerchantLink(value,routing) {
  const url=new URL(value,'https://www.k4studios.com');
  if(url.origin!=='https://www.k4studios.com'||/(?:^|\/)(?:Engrained|Archive|Archives|Archived|Expeditions)(?:\/|$)/i.test(url.pathname))return value;
  const legacy=legacyMerchantTarget(url.href,routing);if(legacy)return legacy;
  const match=url.pathname.match(/\/(i-[A-Za-z0-9]+)\/?$/);if(!match||!routing.canonicalById[match[1]])return value;
  url.pathname=routing.canonicalById[match[1]];
  if(routing.defaultPrintById[match[1]]&&!url.searchParams.has('print'))url.searchParams.set('print',routing.defaultPrintById[match[1]]);
  return url.href;
}
