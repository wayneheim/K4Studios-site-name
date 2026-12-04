import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePictureShowMode} from '../src/utils/pictureShowMode.js';

test('existing packaged shows keep their standard or booth behavior without a mode field',()=>{
  assert.equal(resolvePictureShowMode(),'standard');
  assert.equal(resolvePictureShowMode({presentationMode:false}),'standard');
  assert.equal(resolvePictureShowMode({presentationMode:true}),'booth');
  assert.equal(resolvePictureShowMode({showMode:'unknown',presentationMode:true}),'booth');
});

test('the saved selection takes precedence over the legacy boolean',()=>{
  assert.equal(resolvePictureShowMode({showMode:'standard',presentationMode:true}),'standard');
  assert.equal(resolvePictureShowMode({showMode:'booth',presentationMode:false}),'booth');
  assert.equal(resolvePictureShowMode({showMode:'commercial-narration',presentationMode:true}),'commercial-narration');
});
