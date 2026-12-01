import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/lib/smugmug.ts'],bundle:true,write:false,format:'esm',platform:'node',define:{'import.meta.env.SMUGMUG_API_KEY':'undefined'}});
const {getPublicSmugMugGalleryPage}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
test('prebuilt server uses runtime key and fails before fetching when no key exists',async()=>{
 const previousKey=process.env.SMUGMUG_API_KEY,previousFetch=globalThis.fetch,requests=[];
 try{
  process.env.SMUGMUG_API_KEY='  runtime-test-key  ';
  globalThis.fetch=async value=>{
   const url=new URL(value);requests.push(url);assert.equal(url.searchParams.get('APIKey'),'runtime-test-key');
   if(url.pathname.endsWith('!urlpathlookup'))return Response.json({Response:{Album:{Uri:'/api/v2/album/Example'}}});
   if(url.pathname==='/api/v2/album/Example')return Response.json({Response:{Album:{Name:'Example',WebUri:'https://example.invalid/gallery',ImageCount:0,Uris:{AlbumImages:{Uri:'/api/v2/album/Example!images'}}}}});
   if(url.pathname.endsWith('!images'))return Response.json({Response:{AlbumImage:[],Pages:{Total:0}}});
   throw Error('Unexpected API call');
  };
  const result=await getPublicSmugMugGalleryPage({nickname:'example',galleryPath:'/Example',includePrices:false});
  assert.equal(result.total,0);assert.equal(requests.length,3);
  delete process.env.SMUGMUG_API_KEY;
  await assert.rejects(getPublicSmugMugGalleryPage({nickname:'example',galleryPath:'/Example'}),/SMUGMUG_API_KEY is missing/);
  assert.equal(requests.length,3);
 }finally{globalThis.fetch=previousFetch;if(previousKey===undefined)delete process.env.SMUGMUG_API_KEY;else process.env.SMUGMUG_API_KEY=previousKey;}
});
