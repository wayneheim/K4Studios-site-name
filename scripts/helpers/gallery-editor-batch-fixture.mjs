// Real endpoint implementations; all dataset/registry I/O stays in memory.
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createGalleryItemHandler } = require('../../netlify/functions/updateGalleryItem.cjs');

export const fixtureDataset = '/src/data/Other/Photo-Shoots/South-Dakota/Fiddlers-Green-26-Expedition.mjs';
export function createBatchFixture({ count = 12, onWrite } = {}) {
  const records = Array.from({ length: count }, (_, index) => ({ id: `batch-${index + 1}`, title: `Chapter ${index + 1}`, alt: `Old alt ${index + 1}`, keywords: ['old'], sortOrder: index + 1, visibility: 'show', customFutureField: 'preserve me', srcX2: 'https://example.test/original-X2.jpg' }));
  const galleryPath = path.resolve(fixtureDataset.slice(1));
  const registryPath = path.resolve('src/data/seriesRegistry.json');
  const registry = { images: {}, series: {} };
  for (const record of records) {
    registry.images[`${record.id}:${fixtureDataset}`] = record.id;
    registry.series[record.id] = { primaryImageId: record.id, tiers: ['sketch', 'foundation', 'chronicle'], yearCreated: '2000', excludeSizes: {}, editionData: {}, occurrences: [{ imageId: record.id, galleryPath: fixtureDataset }] };
  }
  const files = new Map([[galleryPath, `export const galleryData = ${JSON.stringify(records, null, 2)};`], [registryPath, JSON.stringify(registry)]]);
  const writes = [];
  const memory = {
    async readFile(filename) { if (files.has(filename)) return files.get(filename); const error = new Error('Missing fixture'); error.code = 'ENOENT'; throw error; },
    async writeFile(filename, text) { files.set(filename, text); writes.push(filename); await onWrite?.(filename, { files, galleryPath, registryPath }); },
  };
  const handler = createGalleryItemHandler(memory);
  return { handler, files, writes, galleryPath, registryPath, records,
    async readRecords() { return JSON.parse((await handler({ httpMethod: 'GET', queryStringParameters: { datasetPath: fixtureDataset } })).body).items; },
    readRegistry() { return JSON.parse(files.get(registryPath)); },
  };
}

export function tenEdits() {
  return Array.from({ length: 10 }, (_, index) => ({ id: `batch-${index + 1}`, patch: { alt: `Saved alt ${index + 1}`, keywords: ['new', `chapter-${index + 1}`], rating: 4 }, registryRequests: [{ action: 'register', imageId: `batch-${index + 1}`, galleryPath: fixtureDataset, tiers: ['sketch', 'foundation', 'chronicle'], yearCreated: `${2010 + index}` }] }));
}
export const batchEvent = edits => ({ httpMethod: 'POST', body: JSON.stringify({ action: 'saveEditorBatch', datasetPath: fixtureDataset, edits }) });
