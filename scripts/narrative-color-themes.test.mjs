import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { themes } from '../src/data/themes/themes.mjs';
import { galleryData } from '../src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color.mjs';
import { galleryData as nativeData } from '../src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Native-Americans/NA-Color.mjs';
import { themeMatchesGallery } from '../src/utils/themeLinks.mjs';
import { mergeThemeImages } from '../src/utils/themeImages.mjs';

const packet = JSON.parse(fs.readFileSync(new URL('./fixtures/narrative-color-themes.json', import.meta.url)));
const dataset = 'src/data/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color.mjs';
const galleryPath = dataset.replace('src/data', '').replace('.mjs', '');
const available = themes.filter(theme => themeMatchesGallery(theme, galleryPath, { surface: 'all' }));

test('the original sixteen Narrative themes retain their packet order', () => {
  assert.deepEqual(available.slice(0, 16).map(theme => theme.name), packet.map(theme => theme.name));
});

for (const expected of packet) {
  test(`${expected.name}: exact members, order, count and verbatim description`, () => {
    const theme = available.find(theme => theme.name === expected.name);
    assert.ok(theme, 'Missing theme');
    assert.equal(theme.description, expected.description);
    assert.equal(theme.dataset, dataset);
    assert.equal(theme.additionalDatasets?.length || 0, 0);
    const members = mergeThemeImages(theme, [{ dataset, galleryData }]);
    assert.deepEqual(members.map(image => image.id), expected.members);
    assert.equal(theme.imageCount, expected.count);
    assert.equal(theme.firstImage, expected.members[0]);
  });
}

test('landing keeps only Dust & Thunder and Native Americans', () => {
  assert.deepEqual(themes.filter(theme => themeMatchesGallery(theme, galleryPath)).map(theme => theme.name),
    ['Dust & Thunder', 'Native Americans']);
});

test('twelve appended same-ID twins bring the collection to 528 and preserve source copy', () => {
  assert.equal(galleryData.filter(image => image.id !== 'i-k4studios' && ['normal', 'show'].includes(image.visibility)).length, 528);
  const ids = packet.at(-1).members.slice(-12);
  assert.deepEqual(galleryData.slice(-12).map(image => image.id), ids);
  for (const id of ids) {
    const { sortOrder, themes: membership, ...twin } = galleryData.find(image => image.id === id);
    const { sortOrder: sourceOrder, themes: sourceMembership, ...source } = nativeData.find(image => image.id === id);
    assert.deepEqual(twin, source, id);
    assert.equal(membership['na-narrative-color-images'], packet.at(-1).members.indexOf(id));
  }
});
