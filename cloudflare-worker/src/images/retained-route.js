// Approved retained-Worker prefix. Public pages keep their existing /img/ URLs;
// Cloudflare's redirect selects this route only for JPEG/protected/fallback work.
export function retainedImageRequest(request,env){
 const url=new URL(request.url);
 if(!url.pathname.startsWith('/img-worker/'))return request;
 const headers={'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'};
 if(env?.IMAGE_NATIVE_FALLBACK_ENABLED!=='true')return new Response('Not found',{status:404,headers});
 if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405,headers:{...headers,Allow:'GET, HEAD'}});
 const tail=url.pathname.slice('/img-worker/'.length);
 if(!/^(?:(?:OG|TW|PN|SD)-)?i-[A-Za-z0-9-]+\//.test(tail))return new Response('Invalid image route',{status:400,headers});
 url.pathname='/img/'+tail;
 // Preserve cookies, Referer, client IP, fetch hints and Cloudflare request
 // properties. The existing handler still performs every protection/check.
 return new Request(url,request);
}
