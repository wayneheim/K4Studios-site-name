import assert from 'node:assert/strict';
import test from 'node:test';
import {BROWSE_GALLERY, saveBrowseContext, readBrowseContext, selectBrowseImages, withBrowseContext} from './collectionBrowseContext.mjs';
const storage = () => {const map = new Map(); return {getItem: key => map.get(key), setItem: (key, value) => map.set(key, value)};};
const snapshot = {galleryPath: BROWSE_GALLERY, returnPath: `${BROWSE_GALLERY}/all`, ids: ['i-second', 'i-first'], selection: {orientation: 'horizontal', picks: true, oim: true}};
test('selection and exact sequence survive a chapter link and return link', () => {
  const store = storage();saveBrowseContext(store, snapshot, 'example');
  const context = readBrowseContext(store, `${BROWSE_GALLERY}/i-second?browse=example`, BROWSE_GALLERY, 'i-second');
  assert.deepEqual(context.selection, snapshot.selection);
  assert.deepEqual(selectBrowseImages(context, [{id: 'i-first'}, {id: 'i-other'}, {id: 'i-second'}]).map(i => i.id), snapshot.ids);
  assert.equal(withBrowseContext(context.returnPath + '#collection-grid', context), context.returnPath + '?browse=example#collection-grid');
});
test('unrelated galleries, invalid image membership, and missing storage use ordinary navigation', () => {
  const store = storage();saveBrowseContext(store, snapshot, 'example');
  assert.equal(readBrowseContext(store, '?browse=example', '/Galleries/Other'), null);
  assert.equal(readBrowseContext(store, '?browse=example', BROWSE_GALLERY, 'i-other'), null);
  assert.equal(readBrowseContext(storage(), '?browse=example', BROWSE_GALLERY), null);
  assert.equal(saveBrowseContext(store, {...snapshot, returnPath: '//external.example'}, 'bad'), null);
});
test('loading windows retain placeholders, completed datasets omit deleted images', () => {
  assert.deepEqual(selectBrowseImages(snapshot, [{id: 'i-first'}], true), [{id: 'i-second', __placeholder: true}, {id: 'i-first'}]);
  assert.deepEqual(selectBrowseImages(snapshot, [{id: 'i-first'}]), [{id: 'i-first'}]);
});
test('other gallery collections and Engrained preserve their own selections without crossing galleries', () => {
  for (const galleryPath of ['/Galleries/Fine-Art-Photography/Architecture/Gallery', '/Other/K4-Select-Series/Engrained/Engrained-Series', '/Other/Archive']) {
    const store = storage(), saved = {...snapshot, galleryPath, returnPath: `${galleryPath}/all`};
    assert.equal(saveBrowseContext(store, saved, 'gallery-context'), 'gallery-context');
    const context = readBrowseContext(store, '?browse=gallery-context', galleryPath, 'i-second');
    assert.deepEqual(context.selection, snapshot.selection);
    assert.equal(readBrowseContext(store, '?browse=gallery-context', BROWSE_GALLERY), null);
  }
  for (const galleryPath of ['https://external.example/gallery', '//external.example', '/Galleries/../admin', '/Galleries/Gallery?x=1']) {
    assert.equal(saveBrowseContext(storage(), {...snapshot, galleryPath, returnPath: `${galleryPath}/all`}, 'bad'), null);
  }
});
test('storage stays bounded and denied storage does not break links', () => {
  const store = storage();for(let i=0;i<30;i++)saveBrowseContext(store,snapshot,`context-${i}`);
  assert.equal(readBrowseContext(store,'?browse=context-0',BROWSE_GALLERY),null);
  assert.ok(readBrowseContext(store,'?browse=context-29',BROWSE_GALLERY));
  assert.equal(saveBrowseContext({getItem(){throw Error('denied');}},snapshot,'denied'),null);
  assert.equal(withBrowseContext('/ordinary',null),'/ordinary');
});
