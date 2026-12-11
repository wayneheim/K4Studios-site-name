import assert from 'node:assert/strict';
import test from 'node:test';
import { getWaynePicks } from './waynePicks.mjs';

const galleryPath = '/Galleries/Example/Color';
const theme = {name: "Wayne’s Picks", slug: 'waynes-picks', dataset: 'src/data/Galleries/Example/Color.mjs', allOnly: true};
const images = [
  {id: 'five-star', rating: 5},
  {id: 'picked-first', rating: 3, themes: {'waynes-picks': 0}},
  {id: 'picked-second', rating: 4, themes: {'waynes-picks': 1}},
  {id: 'four-star', rating: 4},
];

test('uses only five-star images when there is no assigned picks theme', () => {
  assert.deepEqual(getWaynePicks({themes: [], images, galleryPath}),
    {themeSlug: null, source: 'rating', imageIds: ['five-star']});
});
test('assigned picks theme replaces the rating fallback and includes position zero', () => {
  assert.deepEqual(getWaynePicks({themes: [theme], images: [...images].reverse(), galleryPath}),
    {themeSlug: 'waynes-picks', source: 'theme', imageIds: ['picked-first', 'picked-second']});
});
test('does not use another gallery’s picks or a hidden theme', () => {
  for (const candidate of [{...theme, dataset: 'src/data/Galleries/Other/Color.mjs'}, {...theme, visible: false}]) {
    assert.deepEqual(getWaynePicks({themes: [candidate], images, galleryPath}).imageIds, ['five-star']);
  }
});
test('an assigned empty theme stays empty instead of silently reverting to ratings', () => {
  const result = getWaynePicks({themes: [theme], images: [{id: 'five-star', rating: 5}], galleryPath});
  assert.equal(result.source, 'theme');
  assert.deepEqual(result.imageIds, []);
});
