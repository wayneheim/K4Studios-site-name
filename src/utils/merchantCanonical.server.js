// Server/build-only: keep the route map out of hydrated browser bundles.
import routing from '../../netlify/edge-functions/_shared/merchantRouting.generated.js';
import {canonicalMerchantLink} from '../lib/commerce/merchantRedirects.mjs';
export function canonicalArtworkLink(value) {
 if(routing.mode!=='shared'||typeof value!=='string'||!/^\/(?:Galleries|Other)\/|^https:\/\/www\.k4studios\.com\/(?:Galleries|Other)\//.test(value))return value;
 const target=canonicalMerchantLink(value,routing);
 if(value.startsWith('/')){const url=new URL(target,'https://www.k4studios.com');return url.pathname+url.search+url.hash;}
 return target;
}
export function canonicalArtworkSitemapLink(value) {
 if(routing.mode!=='shared')return value;
 const url=new URL(value,'https://www.k4studios.com');
 if(/\/(?:Engrained|Archive|Archives|Archived|Expeditions)(?:\/|$)/i.test(url.pathname))return value;
 const id=url.pathname.match(/\/(i-[A-Za-z0-9]+)(?:-sketch|\/print\/[^/]+)?\/?$/)?.[1];
 return id&&routing.canonicalById[id]?'https://www.k4studios.com'+routing.canonicalById[id]:value;
}
export function canonicalSchemaValue(value) {
 if(typeof value==='string') {
  if(!/^\/(?:Galleries|Other)\/|^https:\/\/www\.k4studios\.com\/(?:Galleries|Other)\//.test(value))return value;
  return routing.mode==='shared'?canonicalMerchantLink(value,routing):value;
 }
 if(Array.isArray(value))return value.map(canonicalSchemaValue);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,canonicalSchemaValue(item)]));
 return value;
}
export function canonicalSchemaJSON(value) {
 if(routing.mode!=='shared'||typeof value!=='string'||!/^\s*[\[{]/.test(value))return value;
 try{return JSON.stringify(canonicalSchemaValue(JSON.parse(value))).replace(/</g,'\\u003c');}catch{return value;}
}
