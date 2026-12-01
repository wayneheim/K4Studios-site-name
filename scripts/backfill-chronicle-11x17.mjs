import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { artistProofState, getOfferedEditionSizes } from '../src/data/editionPolicy.js';

const SIZE = '11" x 17"';
const PREVIOUS_SIZE = '16" x 20"';

// Only artworks already offering the smaller existing Chronicle size qualify.
// Keep older sold editions closed to additional sizes.
export function backfillChronicle11x17(registry, state = {}) {
  const eligibleImages = new Set();
  const result = { eligible: 0, addedProofs: 0, excluded: 0, soldEditionsPreserved: 0, legacyStatesUpdated: 0 };
  for (const series of Object.values(registry.series || {})) {
    if (!series.tiers?.includes('chronicle')) continue;
    const data = series.editionData?.chronicle || {};
    const excluded = series.excludeSizes?.chronicle || [];
    const hasSales = Number(data.sold) > 0
      || Object.values(data.soldBySize || {}).some(value => Number(value) > 0)
      || Object.values(data.artistProofsBySize || {}).some(proof => Number(proof.sold) > 0);
    const alreadyDeclared = data.declaredSizes?.includes(SIZE) || Object.hasOwn(data.artistProofsBySize || {}, SIZE);
    if (!alreadyDeclared && (excluded.includes(PREVIOUS_SIZE) || hasSales)) {
      series.excludeSizes ||= {};
      series.excludeSizes.chronicle = [...new Set([...excluded, SIZE])];
      if (hasSales && !alreadyDeclared) {
        data.declaredSizes ||= getOfferedEditionSizes('chronicle', series.excludeSizes);
        result.soldEditionsPreserved++;
      }
      result.excluded++;
      continue;
    }
    // Preserve an explicit exclusion when this migration is run again.
    if (excluded.includes(SIZE)) continue;
    series.editionData ||= {};
    series.editionData.chronicle ||= { soldBySize: {}, printedBySize: {} };
    const edition = series.editionData.chronicle;
    edition.artistProofsBySize ||= {};
    if (!Object.hasOwn(edition.artistProofsBySize, SIZE)) {
      edition.artistProofsBySize[SIZE] = artistProofState();
      result.addedProofs++;
    }
    result.eligible++;
    if (series.primaryImageId) eligibleImages.add(series.primaryImageId);
    for (const occurrence of series.occurrences || []) if (occurrence.imageId) eligibleImages.add(occurrence.imageId);
  }
  for (const record of Object.values(state)) {
    if (record?.series !== 'chronicle' || !eligibleImages.has(record.imageId)) continue;
    if (record.editionLimitsBySize?.[SIZE] === 40) continue;
    record.editionLimitsBySize = { [SIZE]: 40, ...record.editionLimitsBySize };
    result.legacyStatesUpdated++;
  }
  return result;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const registryPath = new URL('../src/data/seriesRegistry.json', import.meta.url);
  const statePath = new URL('../src/data/editionState.json', import.meta.url);
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const result = backfillChronicle11x17(registry, state);
  const write = process.argv.includes('--write');
  if (write) {
    fs.writeFileSync(registryPath, JSON.stringify(registry, null, 2));
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
  }
  console.log(JSON.stringify({ mode: write ? 'written' : 'dry-run', ...result }));
}
