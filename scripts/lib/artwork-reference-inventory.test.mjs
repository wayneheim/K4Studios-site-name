import test from 'node:test';import assert from 'node:assert/strict';
import {parseArtworkPath,parseExternalArtwork} from './artwork-reference-inventory.mjs';
test('artwork identity, semantic size, attribution and src alias retain their existing URLs',()=>{
 assert.equal(parseArtworkPath('/img/i-test/s/the-story.webp').size,'s');
 assert.equal(parseArtworkPath('/img/i-test/title.jpg').size,'l');
 const src=parseArtworkPath('/img/TW-i-test/src.jpg');assert.equal(src.size,'xl');assert.equal(src.requestedSize,'src');assert.equal(src.attribution,'TW');
 assert.equal(parseArtworkPath('https://foreign.test/img/i-test/m.webp'),null);assert.equal(parseArtworkPath('/site-logo.webp'),null);
});
test('SmugMug artwork is inventoried with its original URL and never marked as an R2 candidate',()=>{
 const url='https://photos.smugmug.com/Other/Expeditions/Test/i-test/0/hash/XL/photo.jpg';const record=parseExternalArtwork(url);
 assert.equal(record.publicPath,url);assert.equal(record.imageKey,'i-test');assert.equal(record.size,'xl');assert.equal(record.external,true);
 assert.equal(parseExternalArtwork('https://foreign.test/i-test/L/photo.jpg'),null);
});
