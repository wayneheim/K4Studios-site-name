import fs from 'node:fs';import path from 'node:path';
import {normalizeMerchantFiles} from '../lib/normalize-merchant-files.mjs';
const [directory,routingFile,count]=process.argv.slice(2),files=[];
function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())walk(file);else if(entry.name.endsWith('.html'))files.push(file);}}walk(directory);
const started=performance.now(),result=await normalizeMerchantFiles(files,JSON.parse(fs.readFileSync(routingFile)),{workers:Number(count)});
console.log(JSON.stringify({seconds:(performance.now()-started)/1000,...result,htmlFiles:files.length}));
