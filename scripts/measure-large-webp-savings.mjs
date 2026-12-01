// Local measurement only: never publishes assets or edits migration readiness.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
const root=process.cwd(),output=path.join(root,'tmp/image-migration/webp75-comparison');fs.mkdirSync(output,{recursive:true});
const db=new DatabaseSync(path.join(root,'tmp/image-migration/registry.sqlite'),{readOnly:true});
let rows;
try{
 rows=db.prepare("SELECT image_id,galleries,checksum,serial,assets FROM migration_images WHERE state='ready' ORDER BY image_id").all();
 const lookup=db.prepare("SELECT path FROM migration_conversions WHERE image_id=? AND checksum=? AND slot=? AND json_extract(asset,'$.sha256')=?");
 for(const row of rows){
  row.assets=JSON.parse(row.assets);row.galleries=JSON.parse(row.galleries);
  // Early batches used unversioned cache IDs. Match the verified active SHA
  // rather than excluding those files based on a later cache-ID convention.
  row.paths=Object.fromEntries(['l','xl'].map(slot=>[slot,lookup.all(row.image_id,row.checksum,slot,row.assets[slot].sha256).find(record=>fs.existsSync(record.path))?.path]));
 }
}finally{db.close();}
rows=rows.filter(row=>['l','xl'].every(slot=>row.paths[slot]&&fs.existsSync(row.paths[slot])));
const groups=new Map();
for(const row of rows){const group=row.galleries[0];if(!groups.has(group))groups.set(group,[]);groups.get(group).push(row);}
const rank=id=>crypto.createHash('sha256').update('webp75-measurement:'+id).digest('hex');
for(const group of groups.values())group.sort((a,b)=>rank(a.image_id).localeCompare(rank(b.image_id)));
const selected=[],ids=new Set();
for(const id of ['i-rTwWXgw','i-xpv7z8j','i-LCspRF4','i-7Mzzbvp']){const row=rows.find(row=>row.image_id===id);if(row){selected.push(row);ids.add(id);}}
for(let round=0;selected.length<100;round++){
 let found=false;for(const group of groups.values()){
  const row=group[round];if(!row)continue;found=true;if(ids.has(row.image_id))continue;
  selected.push(row);ids.add(row.image_id);if(selected.length===100)break;
 }if(!found)break;
}
const measurements=[];let next=0;
const started=performance.now();
async function worker(){while(next<selected.length){const row=selected[next++];for(const slot of ['l','xl']){
 const input=fs.readFileSync(row.paths[slot]);const sha=crypto.createHash('sha256').update(input).digest('hex');
 if(sha!==row.assets[slot].sha256)throw Error('Cached JPEG hash does not match active registry');
 const begin=performance.now(),bytes=await sharp(input).webp({quality:75,effort:4}).toBuffer(),meta=await sharp(bytes).metadata();
 if(meta.width!==row.assets[slot].width||meta.height!==row.assets[slot].height)throw Error('Dimensions changed during measurement');
 const measurement={imageId:row.image_id,gallery:row.galleries[0],slot,width:meta.width,height:meta.height,jpegBytes:input.length,webpBytes:bytes.length,savedBytes:input.length-bytes.length,savedPercent:100*(input.length-bytes.length)/input.length,encodeMs:Math.round(performance.now()-begin)};
 measurements.push(measurement);
 if(['i-rTwWXgw','i-xpv7z8j','i-7Mzzbvp'].includes(row.image_id)){
  fs.writeFileSync(path.join(output,row.image_id+'-'+slot+'-q75.webp'),bytes);
 }
}}}
await Promise.all([worker(),worker()]);
const quantile=(values,p)=>{const sorted=values.slice().sort((a,b)=>a-b);return sorted[Math.floor((sorted.length-1)*p)];};
const summary={};for(const slot of ['l','xl']){
 const sample=measurements.filter(row=>row.slot===slot),sum=field=>sample.reduce((n,row)=>n+row[field],0),j=sum('jpegBytes'),w=sum('webpBytes');
 summary[slot]={samples:sample.length,medianJpegBytes:quantile(sample.map(row=>row.jpegBytes),.5),medianWebpBytes:quantile(sample.map(row=>row.webpBytes),.5),meanJpegBytes:j/sample.length,meanWebpBytes:w/sample.length,totalJpegBytes:j,totalWebpBytes:w,weightedSavingsPercent:100*(j-w)/j,medianSavingsPercent:quantile(sample.map(row=>row.savedPercent),.5),p10SavingsPercent:quantile(sample.map(row=>row.savedPercent),.1),p90SavingsPercent:quantile(sample.map(row=>row.savedPercent),.9),largerThanJpeg:sample.filter(row=>row.savedBytes<0).length,medianEncodeMs:quantile(sample.map(row=>row.encodeMs),.5)};
}
const estimate={readyImages:rows.length,jpegBytes:0,additionalWebpBytes:0};
for(const row of rows)for(const slot of ['l','xl']){estimate.jpegBytes+=row.assets[slot].bytes;estimate.additionalWebpBytes+=row.assets[slot].bytes*summary[slot].totalWebpBytes/summary[slot].totalJpegBytes;}
estimate.additionalWebpBytes=Math.round(estimate.additionalWebpBytes);
const result={checkedAt:new Date().toISOString(),quality:75,effort:4,method:'100 deterministic images spread across ready named-gallery groups; includes four familiar Western images; identical pixel dimensions; current-revision cached JPEGs only',images:selected.length,galleries:new Set(selected.map(row=>row.galleries[0])).size,elapsedSeconds:Math.round((performance.now()-started)/1000),cloudflareTransforms:0,netlifyFunctions:0,published:false,summary,storageEstimateKeepingJpegs:estimate,measurements};
fs.writeFileSync('docs/large-webp75-measurement-2026-11-30.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({images:result.images,galleries:result.galleries,elapsedSeconds:result.elapsedSeconds,summary,storageEstimateKeepingJpegs:estimate,examples:measurements.filter(row=>['i-rTwWXgw','i-7Mzzbvp','i-xpv7z8j'].includes(row.imageId))},null,2));
