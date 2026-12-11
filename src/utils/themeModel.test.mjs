import assert from 'node:assert/strict';
import test from 'node:test';
import { themes } from '../data/themes/themes.mjs';
import { themeMatchesGallery, getThemeWidgetThemes } from './themeLinks.mjs';
import { mergeThemeImages } from './themeImages.mjs';
import { createThemeSlug, getThemeSourceDatasets, getThemePickerItems, getThemeShowOn, updateThemeMembership, validateTheme } from './themeModel.mjs';

const a = 'src/data/Galleries/Section/First/Color.mjs';
const b = 'src/data/Galleries/Section/Second/Color.mjs';
const gallery = {name: 'Horses', slug: 'horses-first', dataset: a, scope: 'gallery'};
const image = (id, order) => ({id, visibility: 'show', title: id, rating: 4,
  customData: {keep: true}, themes: order == null ? {'unrelated': 8} : {[gallery.slug]: order, unrelated: 8}});

test('duplicate display names get distinct keys; editing a name need not change its key', () => {
  const first = {...gallery, slug: createThemeSlug('Horses', a, 'gallery')};
  const second = {...gallery, dataset: b, slug: createThemeSlug('Horses', b, 'gallery', [first])};
  assert.notEqual(first.slug, second.slug);
  assert.doesNotThrow(() => validateTheme(first, [first, second]));
  assert.doesNotThrow(() => validateTheme({...first, name: 'New name'}, [second]));
  assert.throws(() => validateTheme({...first}, [first]), /already used/);
  assert.notEqual(createThemeSlug('Horses', a, 'gallery', [first]), first.slug);
});

test('single-gallery ownership excludes other sources even when passed to the merger', () => {
  const malformed = {...gallery, additionalDatasets: [b]};
  assert.throws(() => validateTheme(malformed), /only use their own gallery/);
  assert.deepEqual(getThemeSourceDatasets(malformed), [a]);
  const rows = mergeThemeImages(malformed, [
    {dataset: a, galleryData: [image('i-local', 0)]}, {dataset: b, galleryData: [image('i-other', 1)]},
  ]);
  assert.deepEqual(rows.map(row => row.id), ['i-local']);
  assert.equal(themeMatchesGallery(malformed, '/Galleries/Section/Second/Color', {surface: 'all'}), false);
});

test('shared themes merge any declared gallery, deduplicate IDs, and retain source links', () => {
  const theme = {...gallery, scope: 'shared', additionalDatasets: [b]};
  const sources = [{dataset: a, galleryData: [image('i-twin', 2), image('i-first', 0)]},
    {dataset: b, galleryData: [image('i-twin', 2), image('i-second', 1)]}];
  const rows = mergeThemeImages(theme, sources);
  assert.deepEqual(rows.map(row => row.id), ['i-first', 'i-second', 'i-twin']);
  assert.equal(rows[1].themeGalleryPath, '/Galleries/Section/Second/Color');
  assert.equal(rows[2].themeGalleryPath, '/Galleries/Section/First/Color');
  assert.equal(themeMatchesGallery(theme, '/Galleries/Section/First/Color', {surface: 'all'}), false);
});

test('section aggregation and gallery/all display switches are independent of sources', () => {
  const theme = {...gallery, showOn: {section: true, gallery: false, all: true}, galleryKeys: ['/Galleries/Another']};
  assert.equal(themeMatchesGallery(theme, '/Galleries/Section'), true);
  assert.equal(themeMatchesGallery(theme, '/Galleries/Section/First/Color'), false);
  assert.equal(themeMatchesGallery(theme, '/Galleries/Section/First/Color', {surface: 'all'}), true);
  assert.equal(themeMatchesGallery(theme, '/Galleries/Another'), true);
  assert.deepEqual(getThemeSourceDatasets(theme), [a]);
  assert.deepEqual(getThemeShowOn({...theme, allOnly: true}), {section: false, gallery: false, all: true});
});

test('shared picker includes membership found on a later twin without replacing primary copy', () => {
  const primary = image('i-twin');
  const items = getThemePickerItems([{galleryData: [primary]}, {galleryData: [{...image('i-twin', 0), title: 'Other title'}]}], gallery.slug);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, primary.title);
  assert.equal(items[0].themes[gallery.slug], 0);
  assert.equal(primary.themes[gallery.slug], undefined);
});

test('membership save, removal and rename preserve copy, other tags and source records', () => {
  const sources = [{dataset: a, galleryData: [image('i-twin', 0), image('i-remove', 1)]},
    {dataset: b, galleryData: [image('i-twin', 0), image('i-new')]}];
  const snapshot = structuredClone(sources);
  const saved = updateThemeMembership(sources, 'new-key', ['i-new', 'i-twin'], gallery.slug);
  assert.equal(saved[0].galleryData[0].themes['new-key'], 1);
  assert.equal(saved[1].galleryData[1].themes['new-key'], 0);
  assert.equal(saved[0].galleryData[1].themes[gallery.slug], undefined);
  for (const {galleryData} of saved) for (const row of galleryData) {
    assert.equal(row.themes.unrelated, 8);
    assert.equal(row.customData.keep, true);
  }
  assert.deepEqual(sources, snapshot);
  assert.ok(updateThemeMembership(sources, gallery.slug, []).every(source => source.galleryData.every(row => row.themes[gallery.slug] == null)));
});

test('entire migrated registry has valid scopes, source ownership and unique keys', () => {
  for (const theme of themes) {
    assert.ok(theme.scope);
    assert.ok(theme.showOn);
    assert.equal(theme.scope, 'gallery');
    assert.deepEqual(getThemeSourceDatasets(theme), [theme.dataset]);
    validateTheme(theme, themes);
  }
});

test('Wild West section includes its navigation children even when their legacy URLs sit outside its prefix', () => {
  const portraitTheme = themes.find(theme => theme.slug === 'cowboys-and-horses');
  const section = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West';
  assert.equal(themeMatchesGallery(portraitTheme, section), true);
  assert.equal(themeMatchesGallery(portraitTheme, section + '/Western-Narratives/Color'), false);
});

test('future multi-gallery themes lead section widgets while gallery widgets keep registry order', () => {
  const local = themes.find(theme => theme.slug === 'dust-thunder');
  const shared = {...local, name: 'Across the West', slug: 'across-the-west', scope: 'shared',
    additionalDatasets: [themes.find(theme => theme.slug === 'cowboys-and-horses').dataset]};
  const registry = [local, shared];
  const section = '/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West';
  assert.deepEqual(getThemeWidgetThemes(registry, section).map(theme => theme.slug), ['across-the-west', 'dust-thunder']);
  assert.deepEqual(getThemeWidgetThemes(registry, local.dataset).map(theme => theme.slug), ['dust-thunder', 'across-the-west']);
  assert.equal(themes.some(theme => theme.scope === 'shared'), false);
});
