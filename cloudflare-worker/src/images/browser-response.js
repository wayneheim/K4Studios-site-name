// Outward policy for retained Worker delivery only. Native CDN/R2 image GETs
// never import or execute this module and never perform a registry lookup.
export function preparedBrowserResponse(response,request,proof){
 if(response.status!==200)return response;
 if(proof?.kind!=='prepared-current-r2'||!['s','m','l','xl','x2'].includes(proof.slot)||!Number.isFinite(proof.validatedAt)||proof.validatedAt>Date.now()||
    response.headers.get('ETag')!==proof.etag||response.headers.get('X-K4-Revision')!==proof.revision||response.headers.get('Content-Type')!==proof.contentType)
  throw Error('Browser caching requires trusted current prepared-generation context');
 const headers=new Headers(response.headers);
 // Age belongs to the immutable internal cache entry. This stable alias was
 // selected against the current publication at validatedAt, without reencoding.
 headers.delete('Age');headers.delete('Expires');headers.set('Date',new Date(proof.validatedAt).toUTCString());
 headers.set('Cache-Control','public, max-age=86400, must-revalidate');
 const tags=(request.headers.get('If-None-Match')||'').split(',').map(tag=>tag.trim().replace(/^W\//,''));
 const unchanged=['GET','HEAD'].includes(request.method)&&(tags.includes('*')||tags.includes(proof.etag));
 if(unchanged)headers.delete('Content-Length');
 return new Response(unchanged||request.method==='HEAD'?null:response.body,{status:unchanged?304:200,headers});
}
