// Source-side lists are written by the importer. They are bundled for checkout
// and emitted as physical JSON files for browsing during the site build.
import registry from '../data/Other/Expeditions/registry.json';
import lists from '../data/Other/Expeditions/graduationLists.generated.js';
import {createExpeditionReleaseIndex} from '../utils/expeditionRelease.mjs';

export const expeditionGraduations=Object.fromEntries(registry.map(expedition=>[
  expedition.slug,{graduated:lists[expedition.slug],href:expedition.graduationHref},
]));
const indexes=new Map(Object.entries(expeditionGraduations).map(([slug,list])=>[
  slug,createExpeditionReleaseIndex(list.graduated,list.href),
]));
export function getExpeditionGraduationIndex(slug) {
  const index=indexes.get(slug);
  if(!index)throw new Error('Unknown Expedition graduation list.');
  return index;
}
