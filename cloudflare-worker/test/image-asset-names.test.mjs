import test from 'node:test';
import assert from 'node:assert/strict';
import {IMAGE_PROFILE,imageAssetLocation,parseImageAssetKey,validImageAsset} from '../src/images/profiles.js';
const id='i-WkSzw97',checksum='a'.repeat(32),hash='b'.repeat(64);
const source=(name,size='L')=>`https://photos.smugmug.com/Example/${id}/2/token/${size}/${name}`;

test('migration preserves the actual SmugMug basename for every size and changes only converted extensions',()=>{
  for(const slot of ['s','m','l','xl','x2']) {
    const name=`_HF26695-Edit-${slot.toUpperCase()}.jpg`;
    const asset={...imageAssetLocation(id,checksum,IMAGE_PROFILE,slot,source(name,slot.toUpperCase())),sha256:hash};
    const expected=['s','m','l'].includes(slot)?name.replace(/\.jpg$/,'.webp'):name;
    assert.equal(asset.filename,expected);assert.ok(asset.key.endsWith(`/${slot}/${expected}`));
    assert.equal(validImageAsset(asset,id,checksum,slot,IMAGE_PROFILE),true);
    assert.equal(validImageAsset({...asset,filename:'renamed.webp'},id,checksum,slot,IMAGE_PROFILE),false);
  }
});

test('mapped sizes with the same source filename remain separate assets',()=>{
  const small=imageAssetLocation(id,checksum,IMAGE_PROFILE,'s',source('same-name.jpg','M'));
  const medium=imageAssetLocation(id,checksum,IMAGE_PROFILE,'m',source('same-name.jpg','M'));
  assert.equal(small.filename,medium.filename);assert.notEqual(small.key,medium.key);
});

test('existing generic R2 names remain valid while malformed paths and original sources are rejected',()=>{
  const legacy={key:`webp/${id}/${checksum}/${IMAGE_PROFILE}/s.webp`,sha256:hash};
  assert.equal(validImageAsset(legacy,id,checksum,'s',IMAGE_PROFILE),true);
  assert.equal(validImageAsset(legacy,'i-other',checksum,'s',IMAGE_PROFILE),false);
  for(const name of ['bad%2Fname.jpg','bad%5Cname.jpg','bad%00name.jpg','no-extension','image.png'])
    assert.throws(()=>imageAssetLocation(id,checksum,IMAGE_PROFILE,'s',source(name)),/Invalid display filename/);
  assert.throws(()=>imageAssetLocation(id,checksum,IMAGE_PROFILE,'s',source('master.jpg','O')),/Invalid display source/);
  assert.equal(parseImageAssetKey(`webp/${id}/${checksum}/${IMAGE_PROFILE}/l/photo.jpg`),null);
});
