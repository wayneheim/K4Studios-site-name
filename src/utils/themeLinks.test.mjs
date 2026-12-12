import assert from 'node:assert/strict';
import test from 'node:test';
import { themeMatchesGallery, getThemeWidgetThemes, getThemeWidgetUrl, getThemeGalleryTone } from './themeLinks.mjs';
import { themes } from '../data/themes/themes.mjs';

const facing = '/Galleries/Painterly-Fine-Art-Photography/Facing-History';
const portraits = `${facing}/Western-Cowboy-Portraits`;
const narrative = `${facing}/Wild-West/Western-Narratives`;

test('widget tone follows source gallery for nested and hyphenated editions, independently of title and display zone', () => {
  for (const [source, expected] of [
    [`${narrative}/Color`, 'color'],
    [`${narrative}/Black-White`, 'black-white'],
    [`${facing}/Wild-West/Native-Americans/NA-Narratives-Color`, 'color'],
    [`${facing}/Wild-West/Native-Americans/NA-Narratives-Black-White`, 'black-white'],
    ['/Galleries/Painterly-Fine-Art-Photography/Transportation/Trains-Black-White', 'black-white'],
    ['/Galleries/Painterly-Fine-Art-Photography/Landscapes/By-Theme/Water/Water', 'color'],
  ]) {
    for (const name of ['Unique title', 'Same title', 'Black and White']) {
      assert.equal(getThemeGalleryTone({dataset: `src/data${source}.mjs`, name}), expected, source);
    }
  }
});

test('gallery widgets can include every local filter without importing other galleries themes', () => {
  const native = `${facing}/Wild-West/Native-Americans`;
  for (const [path, count] of [[`${narrative}/Color`,17], [`${narrative}/Black-White`,15], [`${native}/NA-Narratives-Color`,4], [`${native}/NA-Narratives-Black-White`,0]]) {
    const selected=getThemeWidgetThemes(themes,path,{includeGalleryThemes:true});
    assert.equal(selected.length,count,path);
    assert.ok(selected.every(theme=>theme.dataset===`src/data${path}.mjs`));
    assert.ok(selected.every(theme=>getThemeWidgetUrl(theme,{galleryKey:path,useAllBrowser:true})===`${path}/all?theme=${theme.slug}&view=grid`));
  }
});

test('every ancestor zone collects its descendant /all themes without changing gallery entrance visibility', () => {
  const horse = themes.find(theme => theme.slug === 'cowboys-and-horses-narrative');
  const humor = themes.find(theme => theme.slug === 'humor');
  for (const zone of ['/Galleries/Painterly-Fine-Art-Photography', facing, `${facing}/Wild-West`, narrative]) {
    const selected = getThemeWidgetThemes(themes, zone);
    assert.ok(selected.includes(horse), zone);
    assert.ok(selected.includes(humor), zone);
    assert.equal(getThemeWidgetUrl(horse, {galleryKey: zone}), `${narrative}/Color/all?theme=${horse.slug}&view=grid`);
  }
  assert.equal(getThemeWidgetThemes(themes, portraits).includes(horse), false);
  assert.equal(getThemeWidgetThemes(themes, '/Galleries/Fine-Art-Photography').includes(horse), false);
  assert.equal(getThemeWidgetThemes(themes, `${narrative}/Color`).includes(horse), false);
});

test('four-gallery narrative zone collects future Native American themes once and skips hidden or unrelated themes', () => {
  const native = `${facing}/Wild-West/Native-Americans`;
  const galleryPaths = [`${narrative}/Color`, `${narrative}/Black-White`, `${native}/NA-Narratives-Color`, `${native}/NA-Narratives-Black-White`];
  const base = themes.find(theme => theme.slug === 'humor');
  const color = {...base, slug: 'native-color-future', dataset: `src/data${galleryPaths[2]}.mjs`};
  const bw = {...base, slug: 'native-bw-future', dataset: `src/data${galleryPaths[3]}.mjs`};
  const shared = {...color, slug: 'shared-narrative-future', scope: 'shared', allOnly: false,
    showOn: {section: true, gallery: true, all: false}, additionalDatasets: [`src/data${galleryPaths[0]}.mjs`]};
  const hidden = {...color, slug: 'hidden', visible: false};
  const portrait = {...color, slug: 'portrait', dataset: `src/data${portraits}/Color.mjs`};
  const registry = [...themes, color, bw, shared, hidden, portrait];
  const selected = getThemeWidgetThemes(registry, narrative, {galleryPaths});
  assert.equal(selected.filter(theme => theme.slug === shared.slug).length, 1);
  assert.ok(selected.includes(color)); assert.ok(selected.includes(bw));
  assert.equal(selected.includes(hidden), false); assert.equal(selected.includes(portrait), false);
  assert.equal(getThemeWidgetUrl(color, {galleryKey: narrative, galleryPaths}), `${galleryPaths[2]}/all?theme=${color.slug}&view=grid`);
  assert.equal(getThemeWidgetUrl(shared, {galleryKey: narrative, galleryPaths}), `${galleryPaths[2]}?theme=${shared.slug}&view=grid`);
});

test('Portrait and Narrative horse themes stay local and all-only', () => {
  const horseTheme = themes.find(theme => theme.slug === 'cowboys-and-horses');
  assert.equal(themeMatchesGallery(horseTheme, `${portraits}/Color`), false);
  assert.equal(themeMatchesGallery(horseTheme, `${portraits}/Color`, {surface: 'all'}), true);
  assert.equal(themeMatchesGallery(horseTheme, `${narrative}/Color`), false);
  assert.equal(themeMatchesGallery(horseTheme, `${narrative}/Black-White`), false);
  assert.equal(themeMatchesGallery(horseTheme, `${narrative}/Color-Other`), false);
  const narrativeHorse = themes.find(theme => theme.slug === 'cowboys-and-horses-narrative');
  assert.equal(themeMatchesGallery(narrativeHorse, `${narrative}/Color`), false);
  assert.equal(themeMatchesGallery(narrativeHorse, `${narrative}/Color`, {surface: 'all'}), true);
  assert.equal(themeMatchesGallery(narrativeHorse, `${portraits}/Color`, {surface: 'all'}), false);
});

test('Narrative Color landing keeps two doors and excludes portrait-only themes', () => {
  assert.deepEqual(themes.filter(theme => themeMatchesGallery(theme, `${narrative}/Color`))
    .map(theme => theme.slug), [
    'dust-thunder', 'na-narrative-color-images',
  ]);
  assert.equal(themeMatchesGallery(themes.find(theme => theme.slug === 'hardship-sorrow'), `${narrative}/Color`), false);
});

test('black-and-white landing shows only its three packet features', () => {
  assert.deepEqual(themes.filter(theme => themeMatchesGallery(theme, `${narrative}/Black-White`))
    .map(theme => theme.name), ['Frontier Women', 'Flashpoint', 'Dust & Thunder']);
});

test('hidden themes stay hidden and home themes do not leak onto other collection landings', () => {
  const dust = themes.find(theme => theme.slug === 'dust-thunder');
  assert.equal(themeMatchesGallery(dust, portraits), false);
  assert.equal(themeMatchesGallery({...dust, visible: false}, portraits), false);
  assert.equal(themeMatchesGallery({...dust, visible: false}, `${narrative}/Color`), false);
  assert.equal(themeMatchesGallery(dust, `${portraits}-Other`), false);
  assert.equal(themeMatchesGallery(dust, ''), false);
});

test('all-only themes appear on assigned /all pages and stay off individual gallery entrance widgets', () => {
  const theme = {...themes.find(theme => theme.slug === 'cowboys-and-horses'),
    allOnly: true};
  assert.equal(themeMatchesGallery(theme, `${portraits}/Color`), false);
  assert.equal(themeMatchesGallery(theme, `${narrative}/Color`), false);
  assert.equal(themeMatchesGallery(theme, `${narrative}/Color`, {surface: 'all'}), false);
  assert.equal(themeMatchesGallery(theme, `${portraits}/Color`, {surface: 'all'}), true);
  assert.equal(themeMatchesGallery(theme, `${narrative}/Black-White`, {surface: 'all'}), false);
  assert.equal(themeMatchesGallery({...theme, visible: false}, `${narrative}/Color`, {surface: 'all'}), false);
  assert.equal(themeMatchesGallery({...theme, allOnly: false, showOn: {section: true, gallery: true, all: true}}, `${portraits}/Color`), true);
});
