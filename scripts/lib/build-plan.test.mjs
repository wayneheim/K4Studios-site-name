import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {execFileSync} from 'node:child_process';
import {buildPlan} from './build-plan.mjs';
test('optimized plan preserves every canonical stage and all producer dependencies',()=>{
 const prior=JSON.parse(execFileSync('git',['show','8097e879:package.json'],{encoding:'utf8'}));
 const names=[...prior.scripts.build.matchAll(/npm run ([a-z:-]+)/g)].map(match=>match[1]);names.push('copy:redirects','gen:artwork-routes','refresh:promotional-images','reconcile:images','audit:image-imports');
 assert.deepEqual(buildPlan.map(step=>step.id).toSorted(),names.toSorted());
 const remaining=new Map(buildPlan.map(step=>[step.id,step])),done=new Set();
 while(remaining.size){const ready=[...remaining.values()].filter(step=>step.dependencies.every(id=>done.has(id)));assert.ok(ready.length,'Acyclic dependencies');for(const step of ready){done.add(step.id);remaining.delete(step.id);}}
 const ancestors=id=>{const found=new Set();function visit(key){for(const dep of buildPlan.find(step=>step.id===key).dependencies)if(!found.has(dep)){found.add(dep);visit(dep);}}visit(id);return found;};
 for(const [consumer,producer]of [['gen:carousel-pools','gen:image-manifest'],['gen:carousel-pools','gen:image-id-map'],['gen:commerce-fulfillment-links','gen:image-manifest'],['gen:image-sitemaps','gen:image-filename-slugs'],['gen:image-sitemaps','gen:merchant-products'],['gen:sitemap','gen:image-sitemaps'],['sanitize:public-output','build:astro:fast'],['guard:deploy:ssr','audit:canonical-host'],['guard:deploy:ssr','audit:public-smugmug-links']])assert.ok(ancestors(consumer).has(producer),consumer+' must wait for '+producer);
 const pkg=JSON.parse(fs.readFileSync('package.json'));assert.equal(pkg.scripts.build,'node scripts/build-pipeline.mjs');for(const alias of ['build:fast','build:local:fast'])assert.equal(pkg.scripts[alias],'npm run build');
});
