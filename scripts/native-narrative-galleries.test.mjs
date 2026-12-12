import assert from 'node:assert/strict';
import test from 'node:test';
import {themes} from '../src/data/themes/themes.mjs';
import {mergeThemeImages} from '../src/utils/themeImages.mjs';
import {themeMatchesGallery} from '../src/utils/themeLinks.mjs';
import {getWaynePicks} from '../src/utils/waynePicks.mjs';
import {buildCollectionThemeGrid} from '../src/utils/collectionThemeGrid.mjs';
import {getDirectChapterConfig} from '../src/data/chapterDirectConfigs.js';
import {nativeNarrativeRoutes, legacyNativeNarrativeTarget} from '../src/utils/nativeNarrativeRoutes.mjs';
import {buildArtworkRoutes} from './lib/artwork-routes.mjs';
import {removeGuestNativeNarrativeImageEntries} from './lib/native-narrative-image-sitemaps.mjs';

test('supplemental image sitemaps do not repeat narrative chapters, and owner entries stay intact', () => {
  const chapter=`<url><loc>https://www.k4studios.com${nativeNarrativeRoutes[0].gallery}/i-test</loc><image:image><image:loc>https://www.k4studios.com/img/i-test/l.jpg</image:loc></image:image></url>`;
  const other='<url><loc>https://www.k4studios.com/Galleries/Other/i-unrelated</loc></url>';
  const xml=`<urlset>${chapter}${other}</urlset>`;
  assert.equal(removeGuestNativeNarrativeImageEntries(xml,'image-sitemap-cowboy.xml'),`<urlset>${other}</urlset>`);
  assert.equal(removeGuestNativeNarrativeImageEntries(xml,'image-sitemap-wild-west-native-american-narratives-color.xml'),xml);
  assert.equal(removeGuestNativeNarrativeImageEntries(xml,'product-sitemap.xml'),xml);
});

for (const [index,route] of nativeNarrativeRoutes.entries()) {
  const theme = themes.find(theme => theme.slug === route.slug);
  const {galleryData:source} = await import('../'+theme.dataset);
  const {galleryData} = await import('../src/data'+route.gallery+'.mjs');
  const originals = mergeThemeImages(theme,[{dataset:theme.dataset,galleryData:source}]);
  const images = galleryData.filter(image => image.id !== 'i-k4studios');
  test(`${route.tone}: canonical collection preserves chapter order and original artwork fields independently of guest themes`, () => {
    assert.equal(images.length,index===0?30:15);
    if(index===0) assert.deepEqual(images.map(image=>image.id),originals.map(image=>image.id));
    images.forEach((image,index) => {
      assert.equal(image.sortOrder,index);
      const {sortOrder,galleries,themes:localThemes,...copy}=image;
      const {sortOrder:oldOrder,galleries:oldGalleries,themes:guestThemes,...original}=source.find(row=>row.id===image.id);
      assert.deepEqual(copy,original);
    });
    assert.ok(getDirectChapterConfig(route.gallery));
  });
  test(`${route.tone}: canonical wins over a still-valid Western or portrait chapter`, () => {
    const oldGallery = theme.dataset.replace('src/data','').replace('.mjs','');
    const portrait = route.gallery.replace(/NA-Narratives-[^/]+(?:-White)?$/,route.portrait);
    const id=images[0].id;
    const result=buildArtworkRoutes({[oldGallery]:images,[portrait]:images,[route.gallery]:images}, {routesById:{[id]:[`${oldGallery}/${id}`]}});
    assert.equal(result.byId[id].canonical,`${route.gallery}/${id}`);
    assert.deepEqual(result.moved,[]); // Existing guest chapter remains accessible.
  });
  test(`${route.tone}: legacy entrances migrate, Western /all theme remains a guest`, () => {
    const oldGallery=theme.dataset.replace('src/data','').replace('.mjs','');
    const portrait=route.gallery.slice(0,route.gallery.lastIndexOf('/')+1)+route.portrait;
    for(const path of [oldGallery,portrait,portrait+'/all']) {
      assert.equal(legacyNativeNarrativeTarget(path+'?theme='+route.slug+'&view=grid'),route.gallery+'/all');
    }
    assert.equal(legacyNativeNarrativeTarget(portrait+'/all/themes/'+route.slug),route.gallery+'/all');
    assert.equal(legacyNativeNarrativeTarget(oldGallery+'/all?theme='+route.slug),null);
    assert.equal(legacyNativeNarrativeTarget(oldGallery+'?theme=unrelated'),null);
  });
  test(`${route.tone}: Favorites works beside the packet theme set and stays final`, () => {
    assert.equal(themes.filter(theme=>themeMatchesGallery(theme,route.gallery,{surface:'all'})).length,index===0?4:0);
    const picks=getWaynePicks({themes,images,galleryPath:route.gallery});
    assert.equal(picks.imageIds.length,5);
    const grid=buildCollectionThemeGrid([{name:'Future curated theme'}],picks,{favoritesLast:true});
    assert.equal(grid.at(-1).kind,'picks');
    assert.equal(grid.at(-1).name,"Wayne's Favorites");
  });
}
