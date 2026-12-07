// Compatibility for earlier local/recovery callers. The normal build is now
// the same optimized, complete pipeline, including legitimate feed refreshes.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runBuildPipeline} from './build-pipeline.mjs';
export const runCompleteLocalBuild=options=>runBuildPipeline(options);
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 runCompleteLocalBuild().catch(error=>{console.error(error.message);process.exitCode=1;});
}
