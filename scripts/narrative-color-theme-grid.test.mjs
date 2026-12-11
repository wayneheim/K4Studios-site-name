import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { themes } from '../src/data/themes/themes.mjs';
import { galleryData } from '../src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color.mjs';
import { buildCollectionThemeGrid, getCollectionThemeGridFillers } from '../src/utils/collectionThemeGrid.mjs';
import { themeMatchesGallery } from '../src/utils/themeLinks.mjs';
import { mergeThemeImages } from '../src/utils/themeImages.mjs';
import { getWaynePicks } from '../src/utils/waynePicks.mjs';

const packet = JSON.parse(fs.readFileSync(new URL('./fixtures/narrative-color-theme-grid.json', import.meta.url)));
const dataset = 'src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color.mjs';
const galleryPath = dataset.replace('src/data', '').replace('.mjs', '');
const localThemes = themes.filter(theme => themeMatchesGallery(theme, galleryPath, {surface: 'all'}));
const visibleImages = galleryData.filter(image => image.id !== 'i-k4studios' && ['show', 'normal'].includes(image.visibility));

test('Humor uses the exact fifty approved keys and chapter order, and stays all-only', () => {
  const humor = localThemes.find(theme => theme.slug === 'humor');
  assert.ok(humor);
  assert.equal(localThemes.indexOf(humor), 16);
  assert.equal(humor.imageCount, 50);
  assert.equal(humor.allOnly, true);
  assert.equal(themeMatchesGallery(humor, galleryPath), false);
  assert.deepEqual(mergeThemeImages(humor, [{dataset, galleryData}]).map(image => image.id), packet.humorMembers);
});

test('all eighteen entries use the exact labels and descriptions of record', () => {
  const picks = getWaynePicks({themes, images: visibleImages, galleryPath});
  const grid = buildCollectionThemeGrid(localThemes, picks);
  assert.equal(grid.length, 18);
  const expected = [packet.descriptions.at(-1), ...packet.descriptions.slice(0, -1)]
    .map((entry, index) => ({...entry, slot: index + 1}));
  assert.deepEqual(grid.map(({slot, name, description}) => ({slot, name, description})), expected);
  assert.equal(grid[0].kind, 'picks');
  assert.equal(grid[0].count, visibleImages.filter(image => image.rating === 5).length);
});

test('every shared grid starts with Favorites without dropping themes or reserving empty rows', () => {
  for (const count of [0, 3, 17, 20]) {
    const sample = Array.from({length: count}, (_, index) => ({slug: 'theme-' + index, name: 'Theme ' + index}));
    const grid = buildCollectionThemeGrid(sample, {imageIds: ['i-one', 'i-two'], source: 'rating'});
    assert.equal(grid.length, count + 1);
    assert.equal(grid[0].kind, 'picks');
    assert.deepEqual(grid.map(entry => entry.slot), Array.from({length: count + 1}, (_, index) => index + 1));
    assert.equal(grid.filter(entry => entry.kind === 'picks').length, 1);
    assert.deepEqual(grid.filter(entry => entry.kind === 'theme').map(entry => entry.slug), sample.map(theme => theme.slug));
    assert.equal(new Set(grid.map(entry => entry.slot)).size, grid.length);
  }
});

test('decorative fillers finish only the last occupied row at all responsive widths', () => {
  for (const entries of [1, 2, 4, 6, 11, 18, 21]) {
    const fillers = getCollectionThemeGridFillers(entries);
    for (const [key, columns] of [['desktop', 6], ['tablet', 4], ['mobile', 2]]) {
      const visible = fillers.filter(filler => filler[key]).length;
      assert.equal((entries + visible) % columns, 0);
      assert.equal((entries + visible) / columns, Math.ceil(entries / columns));
    }
  }
});

test('Pics membership follows ratings when the source data changes', () => {
  const images = [{id: 'i-first', rating: 5}, {id: 'i-second', rating: 4}];
  assert.deepEqual(getWaynePicks({themes: [], images, galleryPath}).imageIds, ['i-first']);
  images[1].rating = 5;
  assert.deepEqual(getWaynePicks({themes: [], images, galleryPath}).imageIds, ['i-first', 'i-second']);
});
