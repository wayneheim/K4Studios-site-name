export const pendingImageJobKey = id => `manager/pending/${id}.json`;
export const imageJobKey = id => `manager/jobs/${id}.json`;
export async function recentImageJobIds(store){
 const index=await store.get('manager/job-index.json');
 if(index){const value=await index.json();if(Array.isArray(value.ids))return value.ids.filter(id=>/^[a-f0-9-]{36}$/i.test(id)).slice(0,30);}
 const listings=await Promise.all(['manager/jobs/','manager/pending/'].map(prefix=>store.list({prefix,limit:30})));
 return [...new Set(listings.flatMap(page=>page.objects).map(item=>item.key.match(/\/([a-f0-9-]{36})\.json$/i)?.[1]).filter(Boolean))].slice(0,30);
}
async function recordRecentJob(store,id){
 for(let attempt=0;attempt<8;attempt++){
  const object=await store.get('manager/job-index.json');
  const previous=object?(await object.json()).ids:(await store.list({prefix:'manager/jobs/',limit:50})).objects.map(item=>item.key.match(/\/([a-f0-9-]{36})\.json$/i)?.[1]).filter(Boolean);
  const ids=[id,...(previous||[]).filter(value=>value!==id)].slice(0,50);
  const saved=await store.put('manager/job-index.json',JSON.stringify({ids}),{onlyIf:object?{etagMatches:object.etag}:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});if(saved)return;
 }
}
export async function createImageJob(store, job, onlyIf = { etagDoesNotMatch: '*' }) {
  const saved = await store.put(pendingImageJobKey(job.id), JSON.stringify(job), {
    onlyIf, httpMetadata: { contentType: 'application/json' },
  });
  if (saved) {
    // Pending is the authoritative durable queue. A history-write failure must
    // not orphan work or turn one view into multiple jobs.
    try { await store.put(imageJobKey(job.id), JSON.stringify(job), { httpMetadata: { contentType: 'application/json' } }); } catch {}
    try { await recordRecentJob(store,job.id); } catch { /* The durable job is already safe; bounded history fallback remains available. */ }
  }
  return saved;
}
