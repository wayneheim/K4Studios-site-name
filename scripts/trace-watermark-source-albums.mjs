// Read-only owner metadata for the images that still report watermarked sizes.
import fs from 'node:fs';import {api} from './inspect-smugmug-owner.mjs';
const recheck=JSON.parse(fs.readFileSync('docs/watermark-recheck-2026-11-30.json'));
const held=recheck.rows.filter(row=>row.state==='watermarked'),albums=new Map(),rows=[],errors=[];let next=0;
const readAlbum=uri=>{if(!albums.has(uri))albums.set(uri,api(uri,true,{_verbosity:3}).then(result=>result.body.Response.Album));return albums.get(uri);};
async function worker(){while(next<held.length){const row=held[next++];try{
 const image=(await api('/api/v2/image/'+row.imageId.slice(2),true,{_verbosity:3})).body.Response.Image;
 const uri=image.Uris.ImageAlbum.Uri,album=await readAlbum(uri);
 rows.push({imageId:row.imageId,imageWatermarked:image.Watermarked,sourceAlbum:uri,sourceName:album.Name||album.Title,sourceUrl:album.WebUri,sourceWatermarkEnabled:album.Watermark,websiteGalleries:row.galleries});
 }catch{errors.push({imageId:row.imageId,reason:'Source album metadata unavailable'});}}}
await Promise.all(Array.from({length:4},worker));
const grouped=new Map();for(const row of rows){if(!grouped.has(row.sourceAlbum))grouped.set(row.sourceAlbum,{name:row.sourceName,url:row.sourceUrl,watermarkEnabled:row.sourceWatermarkEnabled,images:[]});grouped.get(row.sourceAlbum).images.push(row.imageId);}
const result={checkedAt:new Date().toISOString(),images:rows.length,errors,galleries:[...grouped.values()].map(row=>({...row,count:row.images.length})).sort((a,b)=>b.count-a.count),rows,readOnly:true};
fs.writeFileSync('docs/watermark-source-albums-2026-11-30.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({...result,rows:undefined}));if(errors.length)process.exitCode=1;
