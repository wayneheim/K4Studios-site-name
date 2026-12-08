export function isPromotionalImage(image,galleryPath=''){
 return Boolean(image?.id)&&image.id!=='i-k4studios'
  &&['show','normal'].includes(String(image.visibility??'').trim().toLowerCase())
  &&image.hidden!==true&&image.show!==false&&!/^\/Other\/Archive(?:\/|$)/i.test(galleryPath);
}
