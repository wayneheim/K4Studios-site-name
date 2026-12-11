const ZONE='bb6ab9b09eedd5be046ef4940b4ffe20';
const ORIGINAL=['www.k4studios.com/img/*','k4studios.com/img/*'];
export async function restoreOriginalImageRoutes(client){
 const response=await client.zoneRequest(ZONE,'workers/routes'),data=await response.json();
 if(!data.success)throw Error('Cannot read image routes for rollback');const restored=[];
 for(const pattern of ORIGINAL){
  const matches=data.result.filter(route=>route.pattern===pattern);
  if(matches.length>1)throw Error('Ambiguous original image route');
  if(matches[0]?.script==='k4-image-proxy'){restored.push({pattern,alreadyRestored:true});continue;}
  const suffix=matches[0]?'workers/routes/'+matches[0].id:'workers/routes';
  const r=await client.zoneRequest(ZONE,suffix,{method:matches[0]?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pattern,script:'k4-image-proxy'})});
  if(!(await r.json()).success)throw Error('Original image route restoration failed');restored.push({pattern,restored:true});
 }
 const verify=await(await client.zoneRequest(ZONE,'workers/routes')).json();
 if(ORIGINAL.some(pattern=>!verify.result?.some(route=>route.pattern===pattern&&route.script==='k4-image-proxy')))throw Error('Original route read-back failed');
 return {restoredAt:new Date().toISOString(),restored,firstRollbackAction:'Original Worker route bindings restored before configuration cleanup'};
}
