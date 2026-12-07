import { spawnSync } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import {refreshImageEligibility} from './lib/image-eligibility.mjs';
import {limitSSRRoutes} from './limit-ssr-routes.mjs';

const eligibility = await refreshImageEligibility(process.cwd());
console.log('[build:image-eligibility] '+JSON.stringify(eligibility));

const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const kwlinkBuildSeed = process.env.K4_KWLINK_BUILD_SEED || new Date().toISOString();

const env = {
  ...process.env,
  PUBLIC_IMAGE_R2_ENABLED: process.env.PUBLIC_IMAGE_R2_ENABLED
    ?? String(JSON.parse(fs.readFileSync(new URL('../src/data/imageDeliveryReady.json', import.meta.url), 'utf8')).enabled === true),
  K4_KWLINK_BUILD_SEED: kwlinkBuildSeed,
  NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=24576',
  UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE || String(Math.min(32, Math.max(4, os.cpus().length))),
  ASTRO_BUILD_CONCURRENCY:
    process.env.ASTRO_BUILD_CONCURRENCY || String(Math.min(16, Math.max(2, Math.floor(os.cpus().length / 2)))),
};

console.log(
  `[build:astro:fast] ASTRO_BUILD_CONCURRENCY=${env.ASTRO_BUILD_CONCURRENCY} UV_THREADPOOL_SIZE=${env.UV_THREADPOOL_SIZE} K4_KWLINK_BUILD_SEED=${env.K4_KWLINK_BUILD_SEED}`
);

const result = spawnSync(npxCmd, ['astro', 'build'], {
  stdio: 'inherit',
  env,
  shell: process.platform === 'win32',
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

if (result.status === 0) {
  await limitSSRRoutes();
  const {finalizeSharedMerchant}=await import('./finalize-shared-merchant.mjs');
  await finalizeSharedMerchant();
}
process.exit(result.status ?? 1);
