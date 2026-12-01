import {runLargeWebpUpgrade} from './wild-west-image-batch.mjs';
const ids=process.argv.find(arg=>arg.startsWith('--ids='))?.slice(6).split(',') || null;
const limitArg=process.argv.find(arg=>arg.startsWith('--limit='));
const limit=limitArg?Number(limitArg.slice(8)):Infinity;
if (limit!==Infinity && (!Number.isInteger(limit)||limit<1)) throw Error('Invalid limit');
try {const result=await runLargeWebpUpgrade({imageIds:ids,limit});if(result.failed.length)process.exitCode=2;}
catch {console.error('L WebP upgrade stopped; inspect the local checkpoint. Credentials suppressed.');process.exitCode=1;}
