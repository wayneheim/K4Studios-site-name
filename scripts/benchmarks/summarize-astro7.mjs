import fs from 'node:fs';
import path from 'node:path';

const directory = path.resolve('tmp/astro7-results');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const duration = text => [...text.matchAll(/([\d.]+)(ms|m|s)/g)]
  .reduce((total, [, value, unit]) => total + Number(value) * ({ms: .001, m: 60, s: 1}[unit]), 0);
const rows = [];
for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
  const dir = path.join(directory, entry.name);
  if (!entry.isDirectory() || entry.name.startsWith('compatibility-') || !fs.existsSync(path.join(dir, 'result.json'))) continue;
  const result = read(path.join(dir, 'result.json'));
  const log = fs.readFileSync(path.join(dir, 'build.log'), 'utf8').replace(/\x1b\[[0-9;]*m/g, '');
  const render = log.match(/prerendering static routes[\s\S]*?Completed in ([\d.ms ]+)\./);
  const profiles = fs.readdirSync(path.join(dir, 'processes')).filter(file => file.endsWith('.json'))
    .map(file => read(path.join(dir, 'processes', file)));
  // Worker-thread resourceUsage and cpuUsage describe the whole process.
  // Count the parent once; summing those thread reports would double count.
  const astro = profiles.find(profile => profile.isMainThread && /[\\/]astro\.mjs$/.test(profile.script || ''));
  const wrapper = profiles.find(profile => profile.isMainThread && /[\\/]build-astro-fast\.mjs$/.test(profile.script || ''));
  const tree = fs.existsSync(path.join(dir, 'process-tree.json')) ? read(path.join(dir, 'process-tree.json')) : null;
  const samples = tree?.samples || [];
  const workers = Object.values(astro?.workerProfiles || {});
  const cpuSamples = (astro?.samples || []).slice(1).map((sample, index) => {
    const previous = astro.samples[index];
    return (sample.cpuUser + sample.cpuSystem - previous.cpuUser - previous.cpuSystem) / 1e6 / (sample.seconds - previous.seconds);
  });
  const cacheBuilds = [...log.matchAll(/\[k4-cache-profile\] (\{[^\n]+\})/g)]
    .flatMap(match => {try {return [JSON.parse(match[1])];} catch {return [];}});
  const row = {
    label: entry.name, workers: result.workers, perWorkerConcurrency: result.perWorkerConcurrency,
    heapMiB: result.heapMiB || 8192, status: result.status, completeSeconds: result.seconds,
    renderingSeconds: render ? duration(render[1]) : null,
    astroProcessSeconds: astro?.seconds, astroCpuSeconds: astro?.cpuSeconds,
    astroAverageCores: astro ? astro.cpuSeconds / astro.seconds : null,
    astroPeakSampledCores: cpuSamples.length ? Math.max(...cpuSamples) : null,
    astroPeakRssGiB: astro ? astro.maxRssMiB / 1024 : null,
    processTreePeakRssGiB: samples.length ? Math.max(...samples.map(sample => sample.rss)) / 2 ** 30 : null,
    processTreePeakPrivateGiB: samples.length ? Math.max(...samples.map(sample => sample.private)) / 2 ** 30 : null,
    astroMainHeapPeakMiB: astro?.samples ? Math.max(...astro.samples.map(sample => sample.heapUsed)) / 2 ** 20 : null,
    nodeVersion: astro?.nodeVersion,
    renderedWorkerResponses: workers.reduce((total, worker) => total + worker.rendered, 0),
    unserializableDynamicFallbacks: workers.reduce((total, worker) => total + worker.unserializableDynamicPaths, 0),
    workerDistribution: workers,
    catalogCacheBuilds: cacheBuilds,
    preservation: fs.existsSync(path.join(dir, 'preservation.json')) ? read(path.join(dir, 'preservation.json')) : null,
    error: result.status ? log.match(/(?:TypeError:|Error:)[^\n]+/)?.[0] : null,
    wrapperExitCode: wrapper?.code,
    nativeExitHex: wrapper?.code < -1000 ? '0x' + (wrapper.code >>> 0).toString(16) : null,
  };
  rows.push(row);
}
const report = {
  checkedAt: new Date().toISOString(),
  production: {astro: '5.12.9', netlify: '6.5.6', reactIntegration: '4.3.0', changed: false},
  experiment: {branch: 'review/astro7-parallel-2026-12-07', astro: '7.4.0', netlify: '8.2.14', reactIntegration: '7.1.9'},
  hardware: {cpu: 'Intel Core i9-14900KS', physicalCores: 24, logicalProcessors: 32, installedRamGB: 96},
  method: 'Serial complete builds; same frozen API responses, clock, seed, product data, generator jobs=4, auxiliary HTML workers=4, UV=16. Actual Astro rendering workers vary independently. The original serial run includes first-build compilation effects; a warmed nonthreaded concurrency=8 control is separate. No cold OS cache flush. Each successful run executes all 24 pipeline stages and full catalog/static/SSR guards.',
  memoryScope: '250ms process-tree working-set/private-commit samples; working sets can count shared pages more than once. Astro RSS is one OS process, including its rendering threads. An 8GB heap flag applies per isolate, not to the combined worker process. Thread cpuUsage/resourceUsage are never summed.',
  rows: rows.sort((a, b) => a.workers - b.workers || a.label.localeCompare(b.label)),
};
fs.writeFileSync(path.join(directory, 'summary.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report.rows.map(({label, status, renderingSeconds, completeSeconds, astroAverageCores, astroPeakRssGiB, processTreePeakRssGiB, error}) =>
  ({label, status, renderingSeconds, completeSeconds, astroAverageCores, astroPeakRssGiB, processTreePeakRssGiB, error})), null, 2));
