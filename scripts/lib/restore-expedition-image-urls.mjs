import fs from 'node:fs';
const snapshots=JSON.parse(fs.readFileSync(new URL('../../src/data/Other/Expeditions/gallerySnapshots.generated.json',import.meta.url)));
const images=new Map(Object.values(snapshots.galleries).flatMap(g=>g.images.map(i=>[i.key,i])));
export function restoreExpeditionImageURLs(html){return html.replace(/(?:https:\/\/www\.k4studios\.com)?\/img\/i-([A-Za-z0-9]+)\/(m|s|l|xl|x2)\.jpg/g,(original,key,size)=>{const i=images.get(key);return i?(['m','s'].includes(size)?i.thumbnailUrl:i.srcL):original;});}
