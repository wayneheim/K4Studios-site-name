import converter from '../lib/expedition-converter-handler.cjs';
export default async function(request){
  const url=new URL(request.url);
  const result=await converter.handler({httpMethod:request.method,queryStringParameters:Object.fromEntries(url.searchParams),
    headers:Object.fromEntries(request.headers),body:['GET','HEAD'].includes(request.method)?null:await request.text()});
  return new Response(result.body,{status:result.statusCode,headers:result.headers});
}
