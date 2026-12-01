// Owner API metadata only. Does not fetch image bytes, enroll, or publish.
import fs from 'node:fs';import {api} from './inspect-smugmug-owner.mjs';import {displaySources} from './wild-west-image-batch.mjs';import {namedImagePlan} from './lib/named-image-plan.mjs';
const remaining=process.argv.includes('--remaining');
const baseline=JSON.parse(fs.readFileSync(remaining?'tmp/image-migration/watermark-final-baseline.json':'tmp/image-migration/watermark-retry-baseline.json'));
const plan=await namedImagePlan(process.cwd()),items=new Map(plan.images.map(item=>[item.id,item]));
const report={startedAt:new Date().toISOString(),checked:0,clean:0,watermarked:0,unknown:0,errors:[],rows:[],imageDownloads:0,productionChanged:false};let next=0;
async function worker(){while(next<baseline.held.length){const row=baseline.held[next++];try{
 const response=await api('/api/v2/image/'+row.image_id.slice(2),true,{_verbosity:3,_expand:'ImageSizeDetails'}),image=response.body.Response.Image;
 const reference=typeof image.Uris.ImageSizeDetails==='string'?image.Uris.ImageSizeDetails:image.Uris.ImageSizeDetails.Uri;
 const details=response.body.Expansions?.[reference]?.ImageSizeDetails||(await api(reference)).body.Response.ImageSizeDetails;
 const sizes=await displaySources(items.get(row.image_id),image,details);
 const slots=Object.fromEntries(Object.entries(sizes).map(([slot,value])=>[slot,{watermarked:value.Watermarked??null,width:value.Width,height:value.Height}]));
 const state=Object.values(slots).some(slot=>slot.watermarked===true)?'watermarked':Object.values(slots).every(slot=>slot.watermarked===false)?'clean':'unknown';
 report[state]++;report.rows.push({imageId:row.image_id,state,galleries:JSON.parse(row.galleries),slots});
 }catch(error){report.errors.push({imageId:row.image_id,reason:/^API HTTP \d+$/.test(error.message)?error.message:'Metadata recheck failed'});}report.checked++;
 if(report.checked%50===0)console.log(JSON.stringify({checked:report.checked,clean:report.clean,watermarked:report.watermarked,unknown:report.unknown,errors:report.errors.length}));
 fs.writeFileSync('tmp/image-migration/watermark-recheck-progress.json',JSON.stringify({...report,rows:undefined,updatedAt:new Date().toISOString()},null,2)+'\n');
}}
await Promise.all(Array.from({length:4},worker));report.checkedAt=new Date().toISOString();report.rows.sort((a,b)=>a.imageId.localeCompare(b.imageId));report.passed=report.errors.length===0&&report.unknown===0;
fs.writeFileSync(remaining?'docs/watermark-final-recheck-2026-11-30.json':'docs/watermark-recheck-2026-11-30.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,rows:undefined}));if(!report.passed)process.exitCode=1;
