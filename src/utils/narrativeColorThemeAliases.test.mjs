import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveNarrativeColorThemeSlug as resolve } from './narrativeColorThemeAliases.mjs';
const gallery = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West/Western-Narratives/Color';

test('saved Narrative links select local horse/women themes and clear Chase', () => {
  assert.equal(resolve('cowboys-and-horses', gallery), 'cowboys-and-horses-narrative');
  assert.equal(resolve('frontier-women', gallery), 'frontier-women-narrative');
  assert.equal(resolve('the-chase', gallery), '');
  assert.equal(resolve('dust-thunder', gallery), 'dust-thunder');
  assert.equal(resolve(null, gallery), null);
});

test('retirement and aliases never change Portrait or black-and-white links', () => {
  for (const path of [gallery.replace('/Color', '/Black-White'), gallery.replace('Wild-West/Western-Narratives', 'Western-Cowboy-Portraits')]) {
    assert.equal(resolve('the-chase', path), 'the-chase');
    assert.equal(resolve('cowboys-and-horses', path), 'cowboys-and-horses');
  }
});
