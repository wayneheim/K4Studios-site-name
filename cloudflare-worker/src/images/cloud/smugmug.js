const encode=value=>encodeURIComponent(String(value)).replace(/[!'()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
const base64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
export async function oauthHeader(url,env,{nonce=crypto.randomUUID(),timestamp=String(Math.floor(Date.now()/1000))}={}){
 const names=['SMUGMUG_API_KEY','SMUGMUG_API_SECRET','SMUGMUG_ACCESS_TOKEN','SMUGMUG_ACCESS_TOKEN_SECRET'];if(names.some(name=>!env[name]))throw Error('Owner connection unavailable');
 const target=new URL(url),oauth={oauth_consumer_key:env.SMUGMUG_API_KEY,oauth_nonce:nonce,oauth_signature_method:'HMAC-SHA1',oauth_timestamp:timestamp,oauth_version:'1.0',oauth_token:env.SMUGMUG_ACCESS_TOKEN};
 const pairs=[...target.searchParams,...Object.entries(oauth)].map(([k,v])=>[encode(k),encode(v)]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]<b[1]?-1:a[1]>b[1]?1:0);
 const message=['GET',target.origin+target.pathname,pairs.map(pair=>pair.join('=')).join('&')].map(encode).join('&');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(encode(env.SMUGMUG_API_SECRET)+'&'+encode(env.SMUGMUG_ACCESS_TOKEN_SECRET)),{name:'HMAC',hash:'SHA-1'},false,['sign']);
 oauth.oauth_signature=base64(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(message)));
 return 'OAuth '+Object.entries(oauth).map(([k,v])=>`${encode(k)}="${encode(v)}"`).join(', ');
}
export function createOwnerApi(env,fetcher=fetch){return async(uri,query={})=>{
 let url=new URL(uri,'https://api.smugmug.com');for(const [k,v]of Object.entries(query))url.searchParams.set(k,v);
 for(let redirect=0;redirect<4;redirect++){
  if(url.origin!=='https://api.smugmug.com')throw Error('Invalid API origin');
  const response=await fetcher(url,{headers:{Accept:'application/json',Authorization:await oauthHeader(url,env)},redirect:'manual',signal:AbortSignal.timeout(30000)});
  if([301,302,303,307,308].includes(response.status)){const location=response.headers.get('location');await response.body?.cancel();if(!location)throw Error('Invalid API redirect');url=new URL(location,url);continue;}
  if(!response.ok){const seconds=Number(response.headers.get('retry-after'))||60;await response.body?.cancel();const error=Error('SmugMug HTTP '+response.status);error.retrySeconds=Math.min(3600,Math.max(60,seconds));throw error;}
  const body=await response.json();if(body.Code!==200)throw Error('SmugMug response unavailable');return body;
 }
 throw Error('API redirect limit');
};}
export const SIZE_FIELDS={S:'ImageSizeSmall',M:'ImageSizeMedium',L:'ImageSizeLarge',XL:'ImageSizeXLarge',X2:'ImageSizeX2Large'};
export function displayUrl(value,id){const url=new URL(value);if(url.protocol!=='https:'||!url.hostname.endsWith('.smugmug.com')||!url.pathname.includes('/'+id+'/')||/\/O\//i.test(url.pathname))throw Error('Invalid display source');return url;}
export async function imageSources(id,map,api){
 const body=await api('/api/v2/image/'+id.slice(2),{_verbosity:3,_expand:'ImageSizeDetails'}),image=body.Response?.Image;
 if(image?.ImageKey!==id.slice(2)||!/^[a-f0-9]{32}$/.test(image.ArchivedMD5||'')||!Number.isInteger(image.Serial))throw Error('Source identity unavailable');
 const ref=typeof image.Uris.ImageSizeDetails==='string'?image.Uris.ImageSizeDetails:image.Uris.ImageSizeDetails.Uri;
 const details=body.Expansions?.[ref]?.ImageSizeDetails||(await api(ref)).Response.ImageSizeDetails;
 if(!details.ImageSizeXLarge)details.ImageSizeXLarge=(await api(image.Uri+'!sizexlarge')).Response.ImageSizeXLarge;
 if(!details.ImageSizeX2Large)details.ImageSizeX2Large=(await api(image.Uri+'!sizex2large')).Response.ImageSizeX2Large;
 const sources={};for(const slot of ['s','m','l','xl','x2']){
  const designator=slot==='x2'?'X2':map?.[slot]||slot.toUpperCase();if(!SIZE_FIELDS[designator])throw Error('Invalid mapped display size');
  const source=details[SIZE_FIELDS[designator]];if(!source?.Url)throw Error('Mapped display size unavailable');displayUrl(source.Url,id);
  sources[slot]={...source,designator};
 }
 return {image,sources};
}
