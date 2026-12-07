import test from 'node:test';import assert from 'node:assert/strict';import {chooseBuildResources} from './build-resources.mjs';
test('defaults fit detected workstation and restricted CI resources; explicit overrides survive',()=>{
 const local=chooseBuildResources({cpus:32,memoryMiB:98304,availableMiB:50000});assert.equal(local.heapMiB,8192);assert.equal(local.htmlWorkers,4);
 for(const [cpus,memoryMiB]of [[2,4096],[6,11264],[1,2048]]){const result=chooseBuildResources({cpus,memoryMiB});assert.ok(result.generatorJobs<=cpus);assert.ok(result.htmlWorkers<=cpus);assert.ok(result.astroConcurrency<=cpus);assert.ok(result.heapMiB<memoryMiB);}
 const explicit=chooseBuildResources({cpus:32,memoryMiB:98304,env:{K4_HTML_WORKERS:'24',K4_BUILD_JOBS:'12',NODE_OPTIONS:'--require=profile.cjs --max-old-space-size=24576'}});assert.equal(explicit.htmlWorkers,24);assert.equal(explicit.generatorJobs,12);assert.equal(explicit.heapMiB,24576);assert.ok(explicit.heapExplicit);
});
