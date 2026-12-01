import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSearchImageGallery} from './searchImageGallery.js';
test('search schema promotes WebP thumbnails to real L JPEG endpoints',()=>{
 const result=buildSearchImageGallery('<img src="/img/i-one/s/art.webp?__k4delivery=test" alt="One"><img src="/img/i-two/m/photo.jpg?__k4delivery=test" alt="Two">','https://www.k4studios.com/Example','Example');
 assert.deepEqual(result['@graph'][0].image.map(i=>i.contentUrl),['https://www.k4studios.com/img/i-one/l/art.jpg','https://www.k4studios.com/img/i-two/l/photo.jpg']);
});
