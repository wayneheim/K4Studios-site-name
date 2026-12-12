import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import test from 'node:test';
import {themes} from '../src/data/themes/themes.mjs';
import {getThemeGalleryPath, getThemeWidgetThemes, getThemeWidgetUrl, themeMatchesGallery} from '../src/utils/themeLinks.mjs';
import {mergeThemeImages} from '../src/utils/themeImages.mjs';
import {getWaynePicks} from '../src/utils/waynePicks.mjs';
import {buildCollectionThemeGrid} from '../src/utils/collectionThemeGrid.mjs';

const packet=JSON.parse(fs.readFileSync(new URL('./fixtures/theme-rollout-2026-12-11.json',import.meta.url)));
test('rollout inventory is 29 galleries, 1973 pieces and 117 themes',()=>{
  assert.equal(packet.length,29);
  assert.equal(packet.reduce((n,g)=>n+g.count,0),1973);
  assert.equal(packet.reduce((n,g)=>n+g.themes.length,0),117);
});
for(const gallery of packet) {
  const {galleryData}=await import(pathToFileURL(path.resolve(gallery.dataset)));
  const images=galleryData.filter(image=>image.id!=='i-k4studios'&&!['hidden','hide','ghost','non','none',''].includes(String(image.visibility??'show').trim().toLowerCase()));
  test(`${gallery.name}: exact themes, members, descriptions, features and Favorites-last`,()=>{
    const available=themes.filter(t=>themeMatchesGallery(t,gallery.galleryPath,{surface:'all'}));
    assert.equal(images.length,gallery.count);
    assert.deepEqual(available.map(t=>t.name),gallery.themes.map(t=>t.name));
    for(const expected of gallery.themes) {
      const actual=available.find(t=>t.slug===expected.slug);
      assert.ok(actual,expected.name);
      assert.equal(actual.dataset,gallery.dataset);
      assert.equal(actual.description,expected.description);
      assert.equal(actual.imageCount,expected.count);
      assert.equal(actual.firstImage,expected.members[0]);
      assert.equal(actual.allOnly,!expected.featured);
      assert.deepEqual(mergeThemeImages(actual,[{dataset:gallery.dataset,galleryData}]).map(i=>i.id),expected.members);
      assert.equal(expected.members.length,expected.count);
      assert.equal(getThemeGalleryPath(actual),gallery.galleryPath);
      assert.equal(getThemeWidgetUrl(actual,{galleryKey:gallery.galleryPath}),gallery.galleryPath+'/all?theme='+actual.slug+'&view=grid');
    }
    const featured=getThemeWidgetThemes(themes,gallery.galleryPath);
    assert.deepEqual(featured.map(t=>t.name),gallery.themes.filter(t=>t.featured).map(t=>t.name));
    assert.ok(featured.length<=3);
    const picks=getWaynePicks({themes,images,galleryPath:gallery.galleryPath});
    assert.equal(picks.source,'rating');
    assert.deepEqual(picks.imageIds,images.filter(i=>i.rating===5).map(i=>i.id));
    const grid=buildCollectionThemeGrid(available,picks,{favoritesLast:true});
    assert.equal(grid.at(-1).kind,'picks');
    assert.equal(grid.at(-1).name,"Wayne's Favorites");
    assert.match(fs.readFileSync('src/pages'+gallery.galleryPath+'/all.astro','utf8'),/\bfavoritesLast\b/);
    const usage=new Map();
    for(const theme of gallery.themes) for(const id of theme.members) usage.set(id,(usage.get(id)||0)+1);
    assert.ok([...usage.values()].every(n=>n<=3));
  });
}
