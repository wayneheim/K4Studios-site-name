import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {buildEnvironment} from './lib/build-resources.mjs';
import {refreshImageEligibility} from './lib/image-eligibility.mjs';
import {limitSSRRoutes} from './limit-ssr-routes.mjs';
import publicOutputSanitizer from './sanitize-public-output.cjs';

const eligibility = await refreshImageEligibility(process.cwd());
console.log('[build:image-eligibility] '+JSON.stringify(eligibility));

const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const kwlinkBuildSeed = process.env.K4_KWLINK_BUILD_SEED || new Date().toISOString();
const seriesRegistry = publicOutputSanitizer.sanitizePublicText(
  fs.readFileSync(new URL('../public/data/seriesRegistry.json', import.meta.url), 'utf8'),
);
const seriesRevision = createHash('sha256').update(seriesRegistry).digest('hex').slice(0, 20);
const seriesRegistryUrl = `/_astro/series-registry.${seriesRevision}.json`;

const env = {
  ...buildEnvironment().env,
  PUBLIC_IMAGE_R2_ENABLED: process.env.PUBLIC_IMAGE_R2_ENABLED
    ?? String(JSON.parse(fs.readFileSync(new URL('../src/data/imageDeliveryReady.json', import.meta.url), 'utf8')).enabled === true),
  K4_KWLINK_BUILD_SEED: kwlinkBuildSeed,
  PUBLIC_SERIES_REGISTRY_URL: seriesRegistryUrl,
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
  // Hash the final public bytes so the release sanitizer leaves this asset unchanged.
  fs.writeFileSync(path.join('dist', seriesRegistryUrl.slice(1)), seriesRegistry);
  if(process.env.K4_BENCH_RAW_HTML) {
    const target=path.resolve(process.env.K4_BENCH_RAW_HTML),allowed=path.resolve('tmp')+path.sep;
    if(!target.startsWith(allowed))throw Error('Raw benchmark capture must stay in this checkout tmp directory');
    fs.cpSync('dist',target,{recursive:true,errorOnExist:true,force:false});
  }
  await limitSSRRoutes();
  const {finalizeSharedMerchant}=await import('./finalize-shared-merchant.mjs');
  await finalizeSharedMerchant();
}
process.exit(result.status ?? 1);
