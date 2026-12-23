import {parse} from 'parse5';
import {decodeHTML} from 'entities';
import {canonicalMerchantLink} from '../../src/lib/commerce/merchantRedirects.mjs';
export function normalizeMerchantHTML(original,routing,{force=false}={}) {
  function needsCorrection(html) {
    function schemaNeeds(value) {
      if(typeof value==='string')return /^\/(?:Galleries|Other)\/|^https:\/\/www\.k4studios\.com\/(?:Galleries|Other)\//.test(value)&&canonicalMerchantLink(value,routing)!==value;
      if(Array.isArray(value))return value.some(schemaNeeds);
      return value&&typeof value==='object'?Object.values(value).some(schemaNeeds):false;
    }
    // Decode JSON before checking URLs, including escaped slashes/Unicode.
    for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi))if(/application\/ld\+json/i.test(match[1])) {
      try{if(schemaNeeds(JSON.parse(match[2])))return true;}catch{/* Original parser also leaves invalid JSON-LD unchanged. */}
    }
    // This is only a preflight. When anything MAY change, the original parse5
    // traversal still decides which actual elements/attributes to rewrite.
    for(const match of html.matchAll(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      const value=decodeHTML(match[1]??match[2]??match[3]);
      if(!/^\/(?:Galleries|Other)\/|^https:\/\/www\.k4studios\.com\/(?:Galleries|Other)\//.test(value))continue;
      const target=canonicalMerchantLink(value,routing),url=new URL(target,'https://www.k4studios.com');
      if((value.startsWith('/')?url.pathname+url.search+url.hash:target)!==value)return true;
    }
    return false;
  }

if(!force&&!needsCorrection(original))return {html:original,parsed:0,links:0};
      const document=parse(original,{sourceCodeLocationInfo:true}),replacements=[];
      function visit(node) {
        if(node.tagName==='script'&&node.attrs?.some(attr=>attr.name==='type'&&attr.value==='application/ld+json')) {
          const raw=(node.childNodes||[]).map(child=>child.value||'').join('');
          try {
            const data=JSON.parse(raw);let changed=false;
            function rewrite(value) {
              if(typeof value==='string'&&/^\/(?:Galleries|Other)\/|^https:\/\/www\.k4studios\.com\/(?:Galleries|Other)\//.test(value)) {
                const target=canonicalMerchantLink(value,routing);
                if(target!==value){changed=true;return target;}
              }
              if(Array.isArray(value))return value.map(rewrite);
              if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,rewrite(item)]));
              return value;
            }
            const updated=rewrite(data),location=node.sourceCodeLocation;
            if(changed&&location?.startTag&&location?.endTag)replacements.push({start:location.startTag.endOffset,end:location.endTag.startOffset,text:JSON.stringify(updated).replace(/</g,'\\u003c')});
          } catch { /* Existing unrelated invalid JSON-LD is reported by its own page audit. */ }
        }
        // Collection links target the chapter belonging to that gallery.
        if(node.tagName==='a'&&!node.attrs?.some(attr=>attr.name==='data-gallery-artwork-path')) {
          const attr=node.attrs?.find(attr=>attr.name==='href');
          if(attr&&/^\/(?:Galleries|Other)\/|^https:\/\/www\.k4studios\.com\/(?:Galleries|Other)\//.test(attr.value)) {
            const target=canonicalMerchantLink(attr.value,routing);
            const url=new URL(target,'https://www.k4studios.com');
            const value=attr.value.startsWith('/')?url.pathname+url.search+url.hash:target;
            if(value!==attr.value) {
              const location=node.sourceCodeLocation?.attrs?.href;
              if(location)replacements.push({start:location.startOffset,end:location.endOffset,text:'href="'+value.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"'});
            }
          }
        }
        for(const child of node.childNodes||[])visit(child);
      }
      visit(document);let result=original;
      for(const change of replacements.sort((a,b)=>b.start-a.start))result=result.slice(0,change.start)+change.text+result.slice(change.end);

return {html:result,parsed:1,links:replacements.length};
}
