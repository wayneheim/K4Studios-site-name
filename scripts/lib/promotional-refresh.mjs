import crypto from 'node:crypto';
import {isPromotionalImage} from '../../src/utils/promotionalImages.mjs';
const escape=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export function choosePromotionalReplacement(records,original,used=new Set()){
 const pool=records.filter(row=>isPromotionalImage(row.image,row.galleryPath)&&!used.has(row.image.id));
 const exact=pool.filter(row=>row.galleryPath===original.galleryPath);
 if(!exact.length)throw Error('No visible promotional replacement in '+original.galleryPath+' for '+original.image.id);
 const rank=row=>crypto.createHash('sha256').update(original.image.id+'|'+row.image.id).digest('hex');
 const strong=exact.filter(row=>Number(row.image.rating||0)>=4),candidates=strong.length?strong:exact;
 return candidates.toSorted((a,b)=>rank(a).localeCompare(rank(b)))[0];
}
export function refreshPromotionalSource(source,original,replacement){
 const old=original.image,newImage=replacement.image,id=escape(old.id);
 const quote=(value,q)=>String(value||'').replaceAll('\\','\\\\').replaceAll(q,'\\'+q).replaceAll('\n','\\n').replaceAll('\r','');
 // Keep an image object's own descriptive fields synchronized with its new ID.
 source=source.replace(new RegExp('\\{[^{}]{0,2500}'+id+'[^{}]{0,2500}\\}','g'),block=>{
  if(!new RegExp('(?:id|src|href)["\']?\\s*:\\s*[^,;]*'+id).test(block))return block;
  for(const key of ['alt','title'])block=block.replace(new RegExp('(\\b'+key+'["\']?\\s*:\\s*)(["\'])(?:\\\\.|(?!\\2)[^\\\\])*?\\2','g'),(_,prefix,q)=>prefix+q+quote(newImage[key]||newImage.title,q)+q);
  return block;
 });
 source=source.replace(/<img\b[^>]*>/gs,tag=>{
  if(!tag.includes(old.id))return tag;
  const alt=String(newImage.alt||newImage.title||'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
  return tag.replace(/\balt="[^"]*"/g,'alt="'+alt+'"');
 });
 source=source.replace(new RegExp('https://photos\\.smugmug\\.com/[^"\'`\\s]*?/'+id+'/[^"\'`\\s]*?/(S|M|L|XL)/[^"\'`\\s)<>]+','g'),(url,size)=>newImage['src'+size]||newImage.srcL||newImage.src||url);
 source=source.replace(new RegExp('/(?:Galleries|Other)/[^"\'`\\s<>]*?/'+id+'(?=[?/#"\'`\\s<>]|$)','g'),replacement.galleryPath+'/'+newImage.id);
 source=source.replace(new RegExp('/img/'+id+'/([^"\'`\\s<>),}]+)','g'),(_,tail)=>'/img/'+newImage.id+'/'+(/^(s|m|l|xl)\.(?:jpg|webp)$/.test(tail)?tail:'l.jpg'));
 source=source.replace(new RegExp('/images/'+id+'\\.(?:webp|jpg|png)','g'),'/img/'+newImage.id+'/s.jpg');
 source=source.replace(new RegExp(id+'(?![A-Za-z0-9])','g'),newImage.id);
 for(const key of ['title','alt'])if(old[key]&&newImage[key])source=source.split(old[key]).join(newImage[key]);
 return source;
}
