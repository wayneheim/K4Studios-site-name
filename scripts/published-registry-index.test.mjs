import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeriesIdLookup, createOimLookup } from '../src/utils/publishedRegistryIndex.mjs';
import { findSeriesId } from '../src/data/seriesAvailability.js';
import { isOimImage } from '../src/utils/contentReview.mjs';

test('indexed published lookups match existing semantics for every registry identity', () => {
  const series = JSON.parse(fs.readFileSync('src/data/seriesRegistry.json'));
  const classification = JSON.parse(fs.readFileSync('src/data/contentClassificationRegistry.json'));
  const lookup = createSeriesIdLookup(series), oim = createOimLookup(classification);
  for (const key of Object.keys(series.images)) {
    const [id, dataset = ''] = key.split(':');
    const gallery = dataset.replace(/^\/src\/data/, '').replace(/\.mjs$/, '');
    assert.equal(lookup(id, gallery), findSeriesId(id, gallery, series));
    assert.equal(lookup(id, '/missing-gallery'), findSeriesId(id, '/missing-gallery', series));
  }
  for (const key of Object.keys(classification.images)) {
    const [id, dataset = ''] = key.split(':');
    for (const gallery of [null, dataset, '/missing-gallery']) assert.equal(oim(id, gallery), isOimImage(id, gallery, classification));
  }
});
test('exact overrides beat fallback and mutable admin readers are not cached', () => {
  const data = { images: { 'i-one:/src/data/Galleries/A.mjs': 'first', 'i-one:/src/data/Galleries/B.mjs': 'second' } };
  const published = createSeriesIdLookup(data);
  assert.equal(published('i-one', '/Galleries/B'), 'second');
  assert.equal(published('i-one', '/Galleries/Other'), 'first');
  data.images['i-one:/src/data/Galleries/A.mjs'] = 'edited';
  assert.equal(findSeriesId('i-one', '/Galleries/A', data), 'edited');
  assert.equal(published('i-one', '/Galleries/A'), 'first');
  assert.equal(createSeriesIdLookup(data)('i-one', '/Galleries/A'), 'edited');
  const oim = createOimLookup({ images: { 'i-one:/src/data/A.mjs': { classification: 'scout' },
    'i-one:/src/data/B.mjs': { classification: 'oim' } } });
  assert.equal(oim('i-one', '/A'), false); assert.equal(oim('i-one-sketch', null), true);
});
test('narrow chapter-loader scope still covers every registered source file', () => {
  const source = fs.readFileSync('src/data/chapterDirectConfigs.js', 'utf8');
  const entries = [...source.matchAll(/galleryModulePath:\s*"([^"]+)"/g)].map(match => match[1]);
  assert.ok(entries.length > 30);
  for (const file of entries) {
    assert.ok(file.startsWith('../data/Galleries/') || ['../data/Other/Archive/Archive.mjs', '../data/Other/K4-Select-Series/Engrained/Engrained-Series.mjs'].includes(file), file);
    assert.ok(fs.existsSync(path.resolve('src/components', file)), file);
  }
});
