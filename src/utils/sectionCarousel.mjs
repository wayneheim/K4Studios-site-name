// Select from build-time public gallery pools. Browser visits never call an API.
export function selectSectionCarousel(data, {random = Math.random, limit = 10} = {}) {
  const galleries=(data?.galleries||[]).filter(g=>g.images?.length);
  const result=[],usedIds=new Set(),uses=new Map();
  const pick=items=>items[Math.min(items.length-1,Math.floor(random()*items.length))];
  const available=g=>g.images.filter(image=>!usedIds.has(image.id));
  const append=(gallery,image)=>{
    result.push({...image,galleryPath:gallery.path});usedIds.add(image.id);
    uses.set(gallery.path,(uses.get(gallery.path)||0)+1);
  };
  const override=data?.openingOverride;
  if(override){
    const gallery=galleries.find(g=>g.path===override.galleryPath);
    const image=gallery?.images.find(i=>i.id===override.id);
    if(image)append(gallery,image);
  }
  while(result.length<limit){
    let candidates=galleries.filter(g=>available(g).length);
    if(!candidates.length)break;
    const previous=galleries.find(g=>g.path===result.at(-1)?.galleryPath);
    // Keep Color/B&W variants of the same collection apart whenever possible.
    const different=candidates.filter(g=>g.collection!==previous?.collection);
    if(different.length)candidates=different;
    if(!result.length){
      const largest=Math.max(...candidates.map(g=>g.count));
      candidates=candidates.filter(g=>g.count===largest);
    }else if(data.alternateGroups){
      const alternating=candidates.filter(g=>g.group!==previous?.group);
      if(alternating.length)candidates=alternating;
    }
    // Visit every eligible gallery before repeating its contribution.
    const least=Math.min(...candidates.map(g=>uses.get(g.path)||0));
    candidates=candidates.filter(g=>(uses.get(g.path)||0)===least);
    if(result.length===limit-1){
      const first=galleries.find(g=>g.path===result[0].galleryPath);
      const seamless=candidates.filter(g=>g.collection!==first?.collection);
      if(seamless.length)candidates=seamless;
    }
    const gallery=pick(candidates);
    append(gallery,pick(available(gallery)));
  }
  return result;
}
