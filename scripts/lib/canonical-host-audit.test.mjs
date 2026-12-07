import test from 'node:test';
import assert from 'node:assert/strict';
import {bareHostLines} from './canonical-host-audit.mjs';
test('canonical audit preserves escaped/plain host detection and line numbers',()=>{
 const original=text=>text.split(/\r?\n/).flatMap((line,i)=>/https?:\/\/k4studios\.com\b|https:\\\/\\\/k4studios\.com\b/gi.test(line)?[i+1]:[]);
 const cases=['','https://www.k4studios.com','https://k4studios.com/art','http://K4STUDIOS.COM?q=x','https:\\/\\/k4studios.com/x',
 'https://k4studios.comevil','https://elsewhere.test\nhttp://k4studios.com\r\nhttps://k4studios.com/x','x'.repeat(100000)+'https://k4studios.com'];
 for(const text of cases)assert.deepEqual(bareHostLines(text),original(text));
});
