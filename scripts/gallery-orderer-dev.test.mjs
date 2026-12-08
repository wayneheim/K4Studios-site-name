import test from 'node:test';
import assert from 'node:assert/strict';
import {galleryOrdererDev} from './gallery-orderer-dev.mjs';

function fixture() {
  const plugin = galleryOrdererDev(), events = {}, sent = [], invalidated = [];
  const editor = {send: message => sent.push(['editor', message])};
  const preview = {send: message => sent.push(['preview', message])};
  const server = {ws: {clients: new Set([editor, preview]), on(name, handler) {events[name] = handler;}}};
  plugin.configureServer(server);
  const update = (file, environment = 'ssr') => plugin.hotUpdate.handler.call({
    environment: {name: environment, moduleGraph: {invalidateModule: module => invalidated.push(module)}},
  }, {file, modules: [{id: file}], server, timestamp: 1});
  return {events, editor, sent, invalidated, update};
}

test('dataset saves keep the orderer open while refreshing public previews and invalidating live data', () => {
  const f = fixture();
  f.events['k4:orderer-open']({}, f.editor);
  for (const environment of ['client', 'ssr']) {
    assert.deepEqual(f.update('C:\\repo\\src\\data\\Galleries\\Color.mjs', environment), []);
  }
  assert.equal(f.invalidated.length, 2);
  assert.deepEqual(f.sent, [['preview', {type: 'full-reload'}]]);
});

test('code changes and dataset changes without an orderer use normal hot reload', () => {
  const f = fixture();
  assert.equal(f.update('/repo/src/data/Galleries/Color.mjs'), undefined);
  f.events['k4:orderer-open']({}, f.editor);
  assert.equal(f.update('/repo/src/components/GalleryOrderer.jsx'), undefined);
  assert.equal(f.invalidated.length, 0);
  assert.equal(f.sent.length, 0);
});

test('leaving the orderer restores normal dataset reloads', () => {
  const f = fixture();
  f.events['k4:orderer-open']({}, f.editor);
  assert.deepEqual(f.update('/repo/src/data/Other/Proof.mjs'), []);
  f.events['k4:orderer-close']({}, f.editor);
  assert.equal(f.update('/repo/src/data/Other/Proof.mjs'), undefined);
});
