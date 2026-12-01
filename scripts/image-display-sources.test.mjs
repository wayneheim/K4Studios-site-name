import test from 'node:test';
import assert from 'node:assert/strict';
import {displaySources} from './wild-west-image-batch.mjs';
test('five display slots preserve actual scraped designators and reject masters or another image',async()=>{
 const names=['Small','Medium','Large','XLarge','X2Large'];
 const details=Object.fromEntries(names.map((name,index)=>['ImageSize'+name,{Url:`https://photos.smugmug.com/Example/i-test/${['S','M','L','XL','X2'][index]}/photo.jpg`,Width:100*(index+1),Height:80*(index+1),Watermarked:false}]));
 const item={id:'i-test',sources:{s:'https://photos.smugmug.com/Example/i-test/M/photo.jpg'}};
 const sources=await displaySources(item,{},details);
 assert.equal(sources.s,details.ImageSizeMedium);assert.equal(sources.x2,details.ImageSizeX2Large);assert.deepEqual(Object.keys(sources),['s','m','l','xl','x2']);
 await assert.rejects(displaySources(item,{}, {...details,ImageSizeXLarge:{...details.ImageSizeXLarge,Url:'https://photos.smugmug.com/Example/i-test/O/master.jpg'}}),/Invalid display source/);
 await assert.rejects(displaySources(item,{}, {...details,ImageSizeXLarge:{...details.ImageSizeXLarge,Url:'https://photos.smugmug.com/Example/i-other/XL/photo.jpg'}}),/Invalid display source/);
});
