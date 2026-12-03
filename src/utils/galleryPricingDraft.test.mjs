import test from 'node:test';
import assert from 'node:assert/strict';
import { acknowledgePricingDraft, reconcilePricingDrafts, saveGalleryPricingDraft } from './galleryPricingDraft.mjs';

test('saving queued pricing sends year, exclusions, counts and proof to their registry', async () => {
  const writes = [];
  await saveGalleryPricingDraft({ image: { id: 'image-1' }, galleryPath: '/gallery.mjs', tiers: ['chronicle'], draft: {
    yearCreated: '', excludeSizes: { chronicle: ['20" x 24"'] },
    printedBySize: { chronicle: { '11" x 17"': 2 } },
    proofs: { ap: { seriesKey: 'chronicle', size: '11" x 17"', value: { price: 250 } } },
  }, fetcher: async (url, options) => { writes.push({ url, ...JSON.parse(options.body) }); return { ok: true }; } });
  assert.deepEqual(writes.map(write => write.action), ['register', 'setEditionData', 'setArtistProof']);
  assert.equal(writes[0].yearCreated, '', 'An explicit year clear must be saved');
  assert.ok(writes.every(write => write.url.endsWith('/seriesRegistry')));
});

test('acknowledging a saved draft preserves edits made while saving', () => {
  assert.deepEqual(acknowledgePricingDraft({ yearCreated: '2021', excludeSizes: {} }, { yearCreated: '2020', excludeSizes: {} }), { yearCreated: '2021' });
});

test('reload removes already saved pricing, while preserving unsaved fields', () => {
  const records = [{ id: 'image-1', _seriesId: 'series-1' }];
  const registry = { series: { 'series-1': { yearCreated: '2020', excludeSizes: {} } } };
  assert.deepEqual(reconcilePricingDrafts({ 'image-1': { yearCreated: '2020', excludeSizes: {} } }, records, registry), {});
  assert.deepEqual(reconcilePricingDrafts({ 'image-1': { yearCreated: '2021' } }, records, registry), { 'image-1': { yearCreated: '2021' } });
});
