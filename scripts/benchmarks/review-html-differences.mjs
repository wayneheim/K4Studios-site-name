import fs from 'node:fs';import path from 'node:path';import {parse} from 'parse5';
const base='tmp/astro7-results';
export const normalizeDecodedPdf=text=>text.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-')
 .replace(/…/g,'...').replace(/™/g,'(tm)').replace(/˜/g,'~').replace(/K4 Studios\s+-\s+Wayne Heim \| wayne@k4studios\.com \| k4studios\.com/g,'').replace(/\s+/g,' ').trim();
export function contents(file,{omitCarousel=false}={}) {
 const text=[],anchors=[];
 function visit(node) {
  if(['script','style','template','head'].includes(node.tagName))return;
  const attrs=Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));
  const classes=(attrs.class||'').split(/\s+/);
  if(classes.includes('gallery-preview-strip')||(omitCarousel&&classes.includes('carousel')))return;
  if(node.nodeName==='#text')text.push(node.value);
  if(node.tagName==='a')anchors.push(attrs.href||'');
  for(const child of node.childNodes||[])visit(child);
 }
 visit(parse(fs.readFileSync(file,'utf8'),{scriptingEnabled:false}));
 return {text:text.join(' ').replace(/\s+/g,' ').trim(),anchors};
}
const reviews=[];
for(const label of ['content-vs-astro5','content-workers24']) {
 const report=JSON.parse(fs.readFileSync(base+'/'+label+'.json'));
 const review={label,strictlyIdentical:report.passed,counts:report.counts,text:[],links:[]};
 for(const row of report.differences) {
  if(row.kind==='text') {
   const a=contents(path.join(report.before,row.file),{omitCarousel:true}).text;
   const b=contents(path.join(report.after,row.file),{omitCarousel:true}).text;
   const carouselOnly=a===b;
   const decoderOnly=row.file.replaceAll('\\','/')==='Other/Narrative-Vacuum-F/index.html'&&normalizeDecodedPdf(a)===normalizeDecodedPdf(b);
   review.text.push({file:row.file,reviewed:carouselOnly||decoderOnly,requiresCorrectionBeforeUpgrade:decoderOnly,reason:carouselOnly?'Existing Math.random carousel selection/caption variation.':decoderOnly?'Node 24 windows-1252 TextDecoder returns U+0092/U+0097; Node 22 returns U+2019/U+2014. Existing PDF normalization only maps control codes. Unicode punctuation also bypasses its byline-removal regex. Normalize both decoder outputs before any upgrade; no source correction is deployed.':'Unexplained text difference.'});
  }
  if(row.kind==='links') {
   const a=contents(path.join(report.before,row.file)).anchors,b=contents(path.join(report.after,row.file)).anchors;
   const changed=[...a.filter(href=>!b.includes(href)),...b.filter(href=>!a.includes(href))];
   const valid=changed.every(href=>/\/i-[A-Za-z0-9]+$/.test(href)&&fs.existsSync(path.join(report.before,href,'index.html'))&&fs.existsSync(path.join(report.after,href,'index.html')));
   review.links.push({file:row.file,reviewed:valid,changedArtworkDestinations:changed.length,allTargetsPhysicalHtml:valid,reason:'Existing randomized inline artwork recommendations/carousels vary; all changed destinations must be artwork URLs with physical HTML in both artifacts.'});
  }
 }
 review.allDifferencesReviewed=[...review.text,...review.links].every(row=>row.reviewed)&&report.counts.headings===0;
 reviews.push(review);
}
const report={checkedAt:new Date().toISOString(),allDifferencesReviewed:reviews.every(row=>row.allDifferencesReviewed),byteIdentical:false,reviews,
 sourceEvidence:['src/components/utils/autoLinkKeywordsInTextHome.ts','src/components/utils/autoLinkKeywordsInTextM.ts','src/data/Galleries/carousel.ts','src/components/GalleryPreviewStrip.astro'],
 limitation:'This review does not claim identical output. Commercial schema, canonical URLs, metadata, feeds, pricing and sitemap dates have separate exact semantic comparisons. Framework upgrade remains withheld because of unresolved native failures, one PDF decoder correction and pending hosted integration validation.'};
fs.writeFileSync(base+'/content-review.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({allDifferencesReviewed:report.allDifferencesReviewed,reviews:reviews.map(({label,counts,allDifferencesReviewed,text,links})=>({label,counts,allDifferencesReviewed,text,unreviewedLinks:links.filter(row=>!row.reviewed)}))},null,2));
