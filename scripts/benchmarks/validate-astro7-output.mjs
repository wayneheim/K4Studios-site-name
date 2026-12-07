import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const base = 'tmp/astro7-results';
const checks = [];
function run(name, args, env = {}) {
  const started = performance.now();
  const result = spawnSync(process.execPath, args, {env: {...process.env, ...env}, encoding: 'utf8', windowsHide: true, maxBuffer: 5 * 1024 * 1024});
  checks.push({name, status: result.status, seconds: (performance.now() - started) / 1000});
  if (result.status !== 0) console.error(result.stdout, result.stderr);
  console.log(name + ': process exit ' + result.status);
}
for (const label of ['workers-4', 'workers-8', 'workers-24', 'workers-4-repeat', 'workers-24-heap24gb', 'serial-concurrency-8']) {
  run(label, ['scripts/benchmarks/compare-round2.mjs', label], {
    K4_COMPARE_BASELINE: base + '/serial/dist', K4_COMPARE_ARTIFACT: base + '/' + label + '/dist',
    K4_COMPARE_REPORT: base + '/' + label + '/preservation.json', K4_COMPARE_IGNORE_SOURCE_DATES: '0',
  });
}
run('Astro 5 adaptive', ['scripts/benchmarks/compare-round2.mjs', 'optimized-adaptive-repeat']);
run('Body content Astro 5 to 7', ['scripts/benchmarks/compare-html-content.mjs',
  'tmp/build-round2/shared-baseline-1/dist', base + '/serial/dist', base + '/content-vs-astro5.json']);
run('Body content serial to 24 workers', ['scripts/benchmarks/compare-html-content.mjs',
  base + '/serial/dist', base + '/workers-24/dist', base + '/content-workers24.json']);
const content = ['content-vs-astro5.json', 'content-workers24.json'].map(file => JSON.parse(fs.readFileSync(path.join(base, file))));
run('Review content differences', ['scripts/benchmarks/review-html-differences.mjs']);
const review=JSON.parse(fs.readFileSync(base+'/content-review.json'));
const report = {checkedAt: new Date().toISOString(), passed: checks.every(row => row.status === 0) && content.every(row => row.passed),
  commercialAndRoutingPassed:checks.slice(0,7).every(row=>row.status===0), allDifferencesReviewed:review.allDifferencesReviewed,
  readyForProductionUpgrade:false, checks,
  content: content.map(({htmlRoutes, passed, counts, scope}) => ({htmlRoutes, passed, counts, scope}))};
fs.writeFileSync(base + '/validation.json', JSON.stringify(report, null, 2) + '\n');
assert.ok(report.passed, 'Inspect individual output comparison reports.');
