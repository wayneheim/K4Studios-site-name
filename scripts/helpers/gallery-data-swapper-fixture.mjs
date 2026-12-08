import { createBatchFixture } from './gallery-editor-batch-fixture.mjs';

export function swapFixture(options = {}) {
  const api = createBatchFixture({ count: 3, ...options });
  const records = api.records.map((item, index) => ({ ...item,
    description: `Description ${index + 1}`, story: `Story ${index + 1}`,
    notes: `Notes ${index + 1}`, keywords: [`keyword-${index + 1}`],
    src: `https://example.test/${item.id}.jpg`,
  }));
  records[0].collectorNotes = records[0].notes; delete records[0].notes;
  records[0].tags = records[0].keywords; delete records[0].keywords;
  api.files.set(api.galleryPath, `export const galleryData = ${JSON.stringify(records, null, 2)};`);
  return { ...api, records };
}
