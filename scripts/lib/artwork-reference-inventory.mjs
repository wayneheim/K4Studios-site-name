import fs from 'node:fs/promises';
import path from 'node:path';
import {parse} from 'parse5';

export function parseArtworkPath(value) {
  let url;
  try { url = new URL(value, 'https://www.k4studios.com'); } catch { return null; }
  if (!['www.k4studios.com','k4studios.com'].includes(url.hostname)) return null;
  const m = url.pathname.match(/^\/(?:img|proxy)\/(?:(OG|TW|PN|SD)-)?(i-[A-Za-z0-9-]+)(?:\/([^?#]+)|\.(jpe?g|webp))$/i);
  if (!m) return null;
  const tail = m[3] || 'l.' + m[4];
  const format = /\.webp$/i.test(tail) ? 'webp' : 'jpg';
  const compact = tail.match(/^(s|m|l|xl|src|x2)(?:\.(?:jpe?g|webp))?$/i);
  const semantic = tail.match(/^(?:(s|m)\/)?[a-z0-9][a-z0-9-]*\.(?:jpe?g|webp)$/i);
  if (!compact && !semantic) return null;
  const requestedSize = (compact?.[1] || semantic?.[1] || 'l').toLowerCase();
  return {imageKey:m[2], size:requestedSize === 'src' ? 'xl' : requestedSize,
    requestedSize, format, publicPath:url.pathname, attribution:m[1] || null};
}
export function parseExternalArtwork(value){
 let url;try{url=new URL(value);}catch{return null;}
 if(url.protocol!=='https:'||!url.hostname.endsWith('.smugmug.com'))return null;
 const id=url.pathname.match(/\/(i-[A-Za-z0-9]+)\//)?.[1];if(!id)return null;
 const size=url.pathname.match(/\/(S|M|L|XL|X2|O)\//)?.[1]?.toLowerCase()||'unknown';
 const format=url.pathname.match(/\.(jpe?g|webp|png)$/i)?.[1]?.toLowerCase();if(!format)return null;
 return {imageKey:id,size,requestedSize:size,format:format==='jpeg'?'jpg':format,publicPath:url.href,external:true};
}

async function* files(dir) {
  let entries; try { entries = await fs.readdir(dir, {withFileTypes:true}); } catch (e) { if(e.code==='ENOENT')return; throw e; }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || ['node_modules','backups'].includes(entry.name)) continue;
    const filename = path.join(dir,entry.name);
    if (entry.isDirectory()) yield* files(filename); else yield filename;
  }
}
const urlPattern = /\/(?:img|proxy)\/(?:(?:OG|TW|PN|SD)-)?i-[A-Za-z0-9-]+(?:\/(?:[sm]\/)?[A-Za-z0-9._%-]+|\.(?:jpe?g|webp))/gi;
function values(text) {
  // HTML/XML entities and URL-encoded Pinterest media values occur in output.
  let decoded=text.replaceAll('\\/','/').replaceAll('&amp;','&');
  decoded=decoded.replace(/%2[fF]|%3[aA]|%2[eE]/g,v=>decodeURIComponent(v));
  return [...decoded.match(urlPattern)||[],...decoded.match(/https:\/\/[A-Za-z0-9.-]+\.smugmug\.com\/[^<>"'\\\s]+?\.(?:jpe?g|webp|png)(?:\?[^<>"'\\\s]*)?/gi)||[]];
}
export async function inventoryArtworkReferences(root, {plan, semanticBuilder, compactBuilder}) {
  const references=new Map(), channels={}, scanned={};
  const register=(value,channel,file)=>{
    const item=parseArtworkPath(value)||parseExternalArtwork(value);if(!item)return;
    const key=item.publicPath,existing=references.get(key)||{...item,channels:new Set(),examples:new Set()};
    existing.channels.add(channel);if(existing.examples.size<3)existing.examples.add(file);
    if(/(?:^|\/)Other\/Expeditions(?:\/|\.)/i.test(file))existing.expeditionReference=true;
    references.set(key,existing);(channels[channel]??=new Set()).add(key);
  };
  const collect=(text,channel,file)=>{for(const value of values(text))register(value,channel,file);};
  for(const area of ['dist','public'])for await(const filename of files(path.join(root,area))){
    const ext=path.extname(filename);if(!['.html','.xml','.json','.js'].includes(ext))continue;
    const rel=path.relative(root,filename).replaceAll('\\','/');
    // Private source maps and dependency assets are not browser image requests.
    if(rel.endsWith('image-manifest.json'))continue;
    const text=await fs.readFile(filename,'utf8');scanned[area]=(scanned[area]||0)+1;
    collect(text,ext==='.html'?'generated-html':ext==='.xml'?(rel.includes('merchant')?'merchant-center':'image-sitemaps'):ext==='.js'?'generated-javascript':'generated-data',rel);
    if(ext!=='.html')continue;
    const document=parse(text);
    function visit(node){
      const attrs=Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));
      if(node.tagName==='meta'&&/^(og:image|twitter:image)/i.test(attrs.property||attrs.name||''))collect(attrs.content||'','social-metadata',rel);
      if(node.tagName==='script'&&attrs.type==='application/ld+json')collect((node.childNodes||[]).map(c=>c.value||'').join(''),'structured-data',rel);
      if(node.tagName==='a'&&/pinterest\.com/i.test(attrs.href||''))collect(attrs.href,'pinterest',rel);
      for(const child of node.childNodes||[])visit(child);
    }visit(document);
  }
  // Enumerate the domain of the actual runtime URL builders. Every eligible
  // image can be reached by navigation, slideshow and zoom, not just the
  // initially rendered artwork. No new URL family is introduced here.
  for(const image of plan.images){
    for(const size of ['s','m','l','xl','src'])register(compactBuilder(image.id,size),'dynamic-javascript','src/utils/imageProxyCore.js');
    for(const gallery of image.galleries)for(const size of ['s','m','l']) {
      register(semanticBuilder(image.id,{galleryPath:'/'+gallery},size),'dynamic-semantic','src/utils/imageProxy.js');
      register(semanticBuilder(image.id,{galleryPath:'/'+gallery},size,{format:'jpeg'}),'jpeg-compatibility','src/utils/imageProxy.js');
    }
    register('/img/PN-'+image.id+'/l.jpg','pinterest','src/components/ShareDrawer.jsx');
  }
  // Include literals outside build output, and identify the source consumers
  // which construct references dynamically so future changes are reviewable.
  const dynamicConsumers=[];
  for await(const filename of files(path.join(root,'src'))){
    if(!/\.(astro|jsx?|tsx?)$/.test(filename))continue;
    const text=await fs.readFile(filename,'utf8'),rel=path.relative(root,filename).replaceAll('\\','/');
    collect(text,'source-literals',rel);
    if(/getProxySrc\(|getSemanticImageUrl\(|selectImageDeliveryUrl\(/.test(text))dynamicConsumers.push(rel);
  }
  const eligible=new Set(plan.images.map(i=>i.id));
  const result=[...references.values()].map(item=>({...item,channels:[...item.channels],examples:[...item.examples],
    classification:item.external?'external-source-retained':eligible.has(item.imageKey)?(['s','m'].includes(item.size)&&item.format==='webp'&&!item.attribution?'native-candidate':'worker-retained'):
      /^i-(?:k4studios|k4video)(?:-|$)/i.test(item.imageKey)?'system-placeholder':'outside-eligible-catalog'}));
  return {references:result,channels:Object.fromEntries(Object.entries(channels).map(([k,v])=>[k,v.size])),scanned,dynamicConsumers};
}
