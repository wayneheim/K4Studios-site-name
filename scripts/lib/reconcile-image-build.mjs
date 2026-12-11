// This orchestrator has no public/runtime imports. Adapters use the existing
// authenticated image publisher; callers must persist the pre-repair report.
import {IMAGE_SLOTS} from '../../cloudflare-worker/src/images/profiles.js';
import {comparePhysicalAssets} from './image-reconciliation.mjs';

export async function reconcileImageBuild({images, objects, registry, heal, verify, persist, workerFallback,slots=IMAGE_SLOTS,registryReady=()=>true}) {
  const expected=[], warnings=[], unavailable=[];
  for(const image of images){
    if(image.galleries?.some(g=>/^\/?Other\/Expeditions(?:\/|$)/i.test(g)))throw Error('Expedition reconciliation is forbidden');
    const pointer=registry[image.id];
    if(!registryReady(pointer)){
      for(const size of slots)unavailable.push({imageKey:image.id,size,reason:'Registry generation is incomplete or not the published source revision'});
      continue;
    }
    for(const size of slots){
      const asset=pointer?.active?.assets?.[size];
      if(asset)expected.push({...asset,imageKey:image.id,size});
      else unavailable.push({imageKey:image.id,size,reason:'Registry derivative absent'});
    }
  }
  const diff=comparePhysicalAssets(expected,objects);
  const gaps=[...diff.missing,...diff.mismatched,...unavailable];
  await persist({phase:'before-repair',expected:images.length*slots.length,present:diff.present.length,gaps});
  // No healer import/owner metadata retrieval/conversion on a complete build.
  const grouped=new Map();for(const gap of gaps){const sizes=grouped.get(gap.imageKey)||new Set();sizes.add(gap.size);grouped.set(gap.imageKey,sizes);}
  const fallbackSlots={}, repaired=[];
  for(const [imageKey,sizes] of grouped){
    const slots=[...sizes];let error;
    try { await heal({imageKey,slots}); } catch(e) { error=e; }
    for(const size of slots){
      // Verification must read current physical bytes after the repair attempt,
      // never rely on the healer's returned state or the old list snapshot.
      if(await verify({imageKey,size})){repaired.push({imageKey,size});continue;}
      const fallback=await workerFallback({imageKey,size});
      if(!fallback?.verified)throw Error(`Publication blocked: no verified image or Worker fallback for ${imageKey}/${size}`);
      (fallbackSlots[imageKey]??=[]).push(size);
      warnings.push({imageKey,size,reason:error?'Healing failed; verified Worker fallback retained':'Derivative remains unavailable; verified Worker fallback retained'});
    }
  }
  const result={phase:'after-repair',required:images.length*slots.length,presentBefore:diff.present.length,missingBefore:gaps.length,repaired:repaired.length,warnings,fallbackSlots};
  await persist(result);return result;
}
