import test from 'node:test';
import assert from 'node:assert/strict';
import { capturePendingEdits, readEditorSession, reconcilePendingEdits, restorePendingEdits, writeEditorSession } from './galleryEditorSession.mjs';

const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};

test('backup, chapter and raw Turbo edits survive repeated reloads without expiring', () => {
  const tab = storage();
  const state = { realBackupMade: true, idx: 10, turboMode: true, turboText: '<<ALT>>\nUnfinished alt\n<<KEYWORDS>>\nnew, keywords' };
  writeEditorSession(tab, '/dataset-a.mjs', state);
  for (let reload = 0; reload < 7; reload++) {
    const restored = readEditorSession(tab, '/dataset-a.mjs');
    assert.deepEqual(restored, { ...state, selectedPath: '/dataset-a.mjs' });
    writeEditorSession(tab, '/dataset-a.mjs', restored);
  }
  assert.equal(readEditorSession(tab, '/dataset-b.mjs'), null);
  assert.equal(readEditorSession(storage(), '/dataset-a.mjs'), null);
});

test('pending Alt and Keywords survive while untouched fields load live values', () => {
  const original = { id: 'image-11', alt: 'Old alt', keywords: ['old'], tags: ['old'], title: 'Old title', _seriesId: 'old-series' };
  const edited = { ...original, alt: '', keywords: ['new'], tags: ['new'], contentSource: 'human' };
  const pending = capturePendingEdits([edited], new Map([[original.id, original]]), new Set([original.id]), new Map([[original.id, new Set(['alt', 'keywords'])]]));
  const fresh = { ...original, title: 'Current live title', _seriesId: 'current-series' };
  const [restored] = restorePendingEdits([fresh], pending);
  assert.equal(restored.alt, '');
  assert.deepEqual(restored.tags, ['new']);
  assert.deepEqual(restored.keywords, ['new']);
  assert.equal(restored.title, 'Current live title');
  assert.equal(restored._seriesId, 'current-series');
  assert.deepEqual(restorePendingEdits([], pending), []);
  assert.deepEqual(capturePendingEdits([edited], new Map(), new Set(), new Map()), []);
});

test('bad or unavailable storage does not crash the editor', () => {
  assert.equal(readEditorSession({ getItem: () => '{broken' }, '/a'), null);
  const unavailable = { getItem() { throw Error('blocked'); }, setItem() { throw Error('quota'); } };
  assert.equal(readEditorSession(unavailable, '/a'), null);
  assert.doesNotThrow(() => writeEditorSession(unavailable, '/a', {}));
});

test('reload drops acknowledged edits and keeps only values still different from disk', () => {
  const fresh = { id: 'image-11', alt: 'Saved alt', notes: 'Saved notes', keywords: ['saved'] };
  const pending = [{ id: fresh.id, values: { alt: 'Saved alt', collectorNotes: 'Saved notes', tags: ['saved'], keywords: ['saved'] }, dirtyFields: ['alt', 'collectorNotes', 'keywords'] }];
  assert.deepEqual(reconcilePendingEdits([fresh], pending), []);
  pending[0].values.alt = 'Still unsaved alt';
  assert.deepEqual(reconcilePendingEdits([fresh], pending), [{ id: fresh.id, values: { alt: 'Still unsaved alt' }, dirtyFields: ['alt'] }]);
});
