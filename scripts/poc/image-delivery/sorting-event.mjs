// Isolated event contract; the production tracking client's whitelist is unchanged.
const actions=new Set(['series','theme','orientation','favorites','search_submit','clear','jump_submit']);
export function sortingEvent({action,interactive=true,previous,next,resultCount,context,eventId,timestamp,order}) {
  if(!interactive)return null;
  if(!actions.has(action))throw Error('Unknown committed collection action');
  if(action!=='search_submit'&&action!=='jump_submit'&&JSON.stringify(previous)===JSON.stringify(next))return null;
  if(!eventId||!context.session_id||!Number.isFinite(timestamp)||!Number.isInteger(order)||!Number.isInteger(resultCount)||resultCount<0)throw Error('Original event identity and context required');
  return {event_id:eventId,event:'collection_control',trigger:action,event_ts_ms:timestamp,event_order:order,
    session_id:context.session_id,visitor_id:context.visitor_id||null,image_id:context.image_id||null,
    gallery_id:context.gallery_id,page_path:context.page_path,selection:{themeId:next.themeId||null,
      orientation:{horizontal:next.orientation?.horizontal===true,vertical:next.orientation?.vertical===true},
      favorites:next.favorites===true,series:next.series||'catalog',searchActive:next.searchActive===true},result_count:resultCount};
}
