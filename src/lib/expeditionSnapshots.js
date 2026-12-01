import snapshot from '../data/Other/Expeditions/gallerySnapshots.generated.json';

export function getExpeditionGallerySnapshot(slug, requestedPage=1) {
  const gallery=snapshot.galleries[slug];
  if(!gallery)throw Error('Missing build-time Expedition snapshot: '+slug);
  const pageSize=24,pageCount=Math.max(1,Math.ceil(gallery.total/pageSize));
  const page=Math.min(pageCount,Math.max(1,Number.parseInt(String(requestedPage),10)||1));
  return {...gallery,page,pageSize,pageCount,images:gallery.images.slice((page-1)*pageSize,page*pageSize)};
}
