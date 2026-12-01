import test from 'node:test';
import assert from 'node:assert/strict';
import { getConfiguredSeries, getOfferedSeries, resolveImageSeries } from '../data/seriesAvailability.js';
import { PAPER_EDITION_LIMITS } from '../data/editionPolicy.js';

test('disabling every limited size restores selected open editions without changing assignments', () => {
  const record = {
    tiers: ['sketch', 'foundation', 'chronicle', 'legend'],
    excludeSizes: Object.fromEntries(Object.entries(PAPER_EDITION_LIMITS).map(([tier, sizes]) => [tier, Object.keys(sizes)])),
  };
  const original = JSON.stringify(record);
  assert.deepEqual(getOfferedSeries({}, record), ['sketch', 'foundation']);
  assert.deepEqual(getConfiguredSeries({}, record), record.tiers);
  assert.equal(JSON.stringify(record), original);
  const chronicleOnly = { ...record, tiers: ['foundation', 'chronicle'] };
  assert.deepEqual(getOfferedSeries({ noSketch: true }, chronicleOnly), ['foundation']);
  assert.deepEqual(getOfferedSeries({ availableSeries: chronicleOnly.tiers, _excludeSizes: record.excludeSizes }), ['sketch', 'foundation']);
});

test('one enabled limited size keeps the artwork limited and re-enabling switches it back', () => {
  const record = {
    tiers: ['foundation', 'chronicle', 'legend'],
    excludeSizes: {
      chronicle: Object.keys(PAPER_EDITION_LIMITS.chronicle),
      legend: ['30" x 40"'],
    },
  };
  assert.deepEqual(getOfferedSeries({}, record), ['legend']);
  record.excludeSizes.legend.push('40" x 60"');
  assert.deepEqual(getOfferedSeries({}, record), ['sketch', 'foundation']);
  record.excludeSizes.chronicle = ['16" x 20"', '20" x 24"'];
  assert.deepEqual(getOfferedSeries({}, record), ['chronicle']);
  record.editionData = { chronicle: { soldBySize: { '11" x 17"': 40 } } };
  assert.deepEqual(getOfferedSeries({}, record), ['chronicle']);
});

test('limited editions exclude both open tiers without changing stored assignments', () => {
  for (const tiers of [['chronicle'], ['legend'], ['foundation', 'chronicle'], ['sketch', 'foundation', 'chronicle', 'legend']]) {
    const record = { tiers };
    const before = [...tiers];
    assert.deepEqual(getOfferedSeries({}, record), tiers.filter(tier => ['chronicle', 'legend'].includes(tier)));
    assert.deepEqual(getConfiguredSeries({}, record), before);
    assert.deepEqual(record.tiers, before);
  }
});

test('open-only pieces keep their offers and noSketch remains respected', () => {
  assert.deepEqual(getOfferedSeries({}), ['sketch', 'foundation']);
  assert.deepEqual(getOfferedSeries({ noSketch: true }), ['foundation']);
  assert.deepEqual(getOfferedSeries({ availableSeries: [] }), ['sketch']);
  assert.deepEqual(getOfferedSeries({ availableSeries: [], noSketch: true }), []);
});

test('Merchant context offers only Sketch even for limited pieces', () => {
  const record = { tiers: ['foundation', 'chronicle', 'legend'] };
  assert.deepEqual(getOfferedSeries({}, record, { merchantSketch: true }), ['sketch']);
  assert.deepEqual(getOfferedSeries({ noSketch: true }, record, { merchantSketch: true }), []);
});

test('gallery-specific registry takes precedence over stale image assignments', () => {
  const image = { id: 'i-test', availableSeries: ['foundation'] };
  const registry = { images: { 'i-test:/src/data/Galleries/Test.mjs': 'limited' }, series: { limited: { tiers: ['legend'] } } };
  assert.deepEqual(resolveImageSeries({ image, galleryPath: '/Galleries/Test', registry }).tiers, ['legend']);
  assert.deepEqual(resolveImageSeries({ image, galleryPath: '/Galleries/Test', registry, merchantSketch: true }).tiers, ['sketch']);
});
