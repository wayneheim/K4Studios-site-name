export const COLLECTION_ACTION_LABELS = Object.freeze({
  theme: 'Theme', favorites: "Wayne's Favorites", oim: 'OIM-1 only', orientation: 'Orientation',
  series: 'Print series', search_submit: 'Title search', search_clear: 'Clear search', clear: 'Clear all', jump_submit: 'Jump to image',
});
export const COLLECTION_SERIES_LABELS = Object.freeze({catalog:'All series',sketch:'Sketch',foundation:'Foundation',chronicle:'Chronicle',legend:'Legend'});
const PREFIX = 'collection:v1:';

// Shared browser/collector contract: return only explicitly allowed, bounded fields.
export function normalizeCollectionControl(value) {
  const selection=value?.selection;
  if(value?.version!==1 || !Object.hasOwn(COLLECTION_ACTION_LABELS,value.action) || !selection
    || !Number.isInteger(value.resultCount) || value.resultCount<0 || value.resultCount>10000
    || !Object.hasOwn(COLLECTION_SERIES_LABELS,selection.series)
    || typeof value.eventId!=='string' || !/^[a-z0-9-]{8,80}$/i.test(value.eventId)
    || ![selection.horizontal,selection.vertical].includes(true)
    || selection.favorites===true && selection.theme!=null
    || selection.theme!=null && (typeof selection.theme!=='string'||!/^[a-z0-9-]{1,100}$/i.test(selection.theme)))return null;
  return {version:1,action:value.action,eventId:value.eventId,
    eventTsMs:Number.isFinite(value.eventTsMs)&&value.eventTsMs>=0?value.eventTsMs:0,
    eventOrder:Number.isInteger(value.eventOrder)&&value.eventOrder>=0?value.eventOrder:0,
    selection:{theme:selection.theme||null,horizontal:selection.horizontal===true,vertical:selection.vertical===true,
      favorites:selection.favorites===true,oim:selection.oim===true,series:selection.series,searchActive:selection.searchActive===true},
    resultCount:value.resultCount};
}

export function encodeCollectionControl(value) {
  const normalized=normalizeCollectionControl(value);
  return normalized ? PREFIX+JSON.stringify(normalized) : null;
}

export function decodeCollectionControl(value) {
  if(typeof value!=='string'||value.length>2048||!value.startsWith(PREFIX))return null;
  try{return normalizeCollectionControl(JSON.parse(value.slice(PREFIX.length)));}catch{return null;}
}
