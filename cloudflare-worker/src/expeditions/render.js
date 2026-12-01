const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fill=(template,values)=>template.replace(/\{\{([A-Z_]+)\}\}/g,(_,key)=>String(values[key]??''));
function attr(html,name,value){const re=new RegExp('\\s'+name+'="[^"]*"');return value===null?html.replace(re,''):re.test(html)?html.replace(re,' '+name+'="'+escape(value)+'"'):html.replace(/^(<[^>]+)>/,'$1 '+name+'="'+escape(value)+'">');}
function link(template,page,current,count,base,kind){
  let html=template;
  const disabled=kind==='previous'?current===1:kind==='next'?current===count:false;
  html=attr(html,'href',disabled?null:base+'?page='+page+'#expedition-grid');
  html=attr(html,'class',kind==='number'?'page-number'+(page===current?' current':''):'page-arrow'+(disabled?' disabled':''));
  html=attr(html,'aria-current',kind==='number'&&page===current?'page':null);
  html=attr(html,'aria-disabled',disabled?'true':null);
  return kind==='number'?html.replace(/>\s*\d+\s*<\/a>$/,'>'+page+'</a>'):html;
}
function pager(template,page,count,base){
  if(count<=1)return '';
  return fill(template.html,{PREVIOUS:link(template.previous,page-1,page,count,base,'previous'),NEXT:link(template.next,page+1,page,count,base,'next'),NUMBERS:Array.from({length:count},(_,i)=>link(template.number,i+1,page,count,base,'number')).join('')});
}
function head(html,base,page,total){
  const canonical='https://www.k4studios.com'+base+(page>1?'?page='+page:'');
  html=html.replace(/<link\b[^>]*rel="canonical"[^>]*>/g,tag=>attr(tag,'href',canonical));
  html=html.replace(/<meta\b[^>]*(?:property="og:url"|name="twitter:url")[^>]*>/g,tag=>attr(tag,'content',canonical));
  return html.replace(/(<script\b[^>]*type="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g,(whole,open,json,close)=>{
    let data;try{data=JSON.parse(json);}catch{return whole;}
    if(data['@type']==='BreadcrumbList')return whole;
    function update(value){if(!value||typeof value!=='object')return;for(const [key,child]of Object.entries(value)){
      if((key==='url'||key==='@id')&&typeof child==='string'&&child.startsWith('https://www.k4studios.com'+base)){
        const suffix=child.includes('#')?child.slice(child.indexOf('#')):'';value[key]=canonical+suffix;
      }else if(key==='numberOfItems')value[key]=total;else update(child);
    }}update(data);return open+JSON.stringify(data).replace(/</g,'\\u003c')+close;
  });
}
function revisionMeta(html,revision){return html.replace('</head>','<meta name="k4-expedition-revision" content="'+escape(revision)+'"><script type="module" src="/expedition-refresh.v1.js"></script></head>');}
export function renderGallery(templates,gallery,page,revision){
  const base='/Other/Expeditions/'+gallery.slug,count=Math.max(1,Math.ceil(gallery.images.length/24));
  const template=templates.pages[page]||templates.pages[1];
  const images=gallery.images.slice((page-1)*24,page*24),total=gallery.images.length;
  const cardHTML=images.map((image,index)=>fill(template.card,{
    KEY:escape(image.key),LARGE:escape(image.srcL),THUMB:escape(image.thumbnailUrl),NUMBER:total-(page-1)*24-index,
    WIDTH:Math.max(1,Number(image.width)||1),HEIGHT:Math.max(1,Number(image.height)||1),LOADING:index<6?'eager':'lazy',
  })).join('');
  const likeProps={images:[1,images.map((image,index)=>[0,{imageId:[0,'i-'+image.key],pageTitle:[0,gallery.title+' — Image '+(total-(page-1)*24-index)]}])]};
  const like=template.like.replace(/\{\{LIKE_PROPS\}\}/g,escape(JSON.stringify(likeProps))).replace(/\{\{FIRST_KEY\}\}/g,escape(images[0]?.key||''));
  let html=fill(template.html,{
    GRID:template.gridOpen+cardHTML+'</section>',
    STATUS:template.status.replace(/Showing images[\s\S]*?from this gallery/,'Showing images '+(total?(page-1)*24+1:0)+'–'+Math.min(page*24,total)+' of '+total+' from this gallery'),
    TOP:pager(template.top,page,count,base),BOTTOM:pager(template.bottom,page,count,base),LIKE:like,
  });
  return revisionMeta(head(html,base,page,total),revision);
}
export function renderIndex(template,galleries,revision){
  let html=template.html;
  for(let index=0;index<galleries.length;index++){
    const image=galleries[index].images[0];let card=template.cards[index];
    if(image)card=card.replace(/<img\b[^>]*>/,tag=>attr(attr(attr(tag,'src',image.thumbnailUrl),'width',image.width),'height',image.height));
    html=html.replace('{{INDEX_'+index+'}}',card);
  }
  return revisionMeta(html,revision);
}
