import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export async function runCompleteLocalBuild({ fastSanitize = false } = {}) {
  const root = process.cwd();
  const canonical = JSON.parse(fs.readFileSync('package.json')).scripts.build;
  const marker = 'npm run sanitize:public-output';
  if (canonical.split(marker).length !== 2) throw Error('Expected one canonical sanitizer step; review the complete pipeline.');
  const command = fastSanitize ? canonical.replace(marker, 'node scripts/sanitize-public-output-fast.mjs --concurrency=16') : canonical;
  const directory = path.join(root, 'tmp/build-performance');
  fs.mkdirSync(directory, { recursive: true });
  const log = fs.createWriteStream(path.join(directory, 'complete-local-build.log'));
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const originalFeed = hash('public/google-merchant-feed.xml');
  const started = performance.now(), events = [];
  let pending = '';
  const capture = chunk => {
    log.write(chunk); pending += chunk.toString();
    let newline;
    while ((newline = pending.indexOf('\n')) >= 0) {
      const line = pending.slice(0, newline).replace(/\r$/, '').replace(/\x1b\[[0-9;]*m/g, ''); pending = pending.slice(newline + 1);
      if (/^> k4-studios@|\[build\].*(?:Building|Complete|Server built)|Rewrote|"sanitizer"|audit passed|REFUSING DEPLOY/.test(line)) {
        const event = { seconds: +((performance.now() - started) / 1000).toFixed(3), line };
        events.push(event); console.log(`[complete-local ${event.seconds}s] ${line}`);
      }
    }
  };
  const exitCode = await new Promise((resolve, reject) => {
    const child = spawn(command, { cwd: root, shell: true, windowsHide: true,
      env: { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=24576',
        UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE || '32',
        ASTRO_BUILD_CONCURRENCY: process.env.ASTRO_BUILD_CONCURRENCY || '16' },
      stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', capture); child.stderr.on('data', capture);
    child.on('error', reject); child.on('close', resolve);
  });
  await new Promise(resolve => log.end(resolve));
  const report = { completedAt: new Date().toISOString(), seconds: (performance.now() - started) / 1000,
    exitCode, fastSanitize, sourceOfTruth: 'package.json scripts.build; every generator and guard retained in canonical order',
    canonicalPipelineSha256: crypto.createHash('sha256').update(canonical).digest('hex'),
    publicMerchantFeedUnchanged: originalFeed === hash('public/google-merchant-feed.xml'), deployed: false,
    logicalCpus: os.cpus().length, physicalMemoryGiB: Math.round(os.totalmem() / 2 ** 30), events,
    ssrRouting: fs.existsSync('.netlify/ssr-routing-budget.json') ? JSON.parse(fs.readFileSync('.netlify/ssr-routing-budget.json')) : null };
  fs.writeFileSync(path.join(directory, 'complete-local-build.json'), JSON.stringify(report, null, 2) + '\n');
  if (exitCode !== 0) throw Error('Complete build failed; inspect tmp/build-performance/complete-local-build.log');
  if (!report.publicMerchantFeedUnchanged) throw Error('Unexpected Merchant feed change; do not publish this artifact.');
  console.log(`[complete-local] PASS ${report.seconds.toFixed(1)}s; all canonical steps completed; feed unchanged; no deploy.`);
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCompleteLocalBuild({ fastSanitize: process.argv.includes('--fast-sanitize') }).catch(error => {
    console.error(error.message); process.exitCode = 1;
  });
}
