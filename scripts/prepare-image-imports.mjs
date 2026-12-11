import crypto from 'node:crypto';
import {namedImagePlan} from './lib/named-image-plan.mjs';
import {prepareImageImports} from './lib/image-import-build.mjs';
import {nativeImageBuildPolicy} from './lib/native-image-build-policy.mjs';
import {IMAGE_PROFILE} from '../cloudflare-worker/src/images/profiles.js';

const root = process.cwd(), policy = nativeImageBuildPolicy(root);
if (policy.enabled && (!policy.namespaceVerified || policy.bucket !== 'k4-public-display')) throw Error('Native image namespace is not verified');
const plan = await namedImagePlan(root, {includePictureShows: true});
let prepare;
const report = await prepareImageImports({root, images: plan.images, profile: IMAGE_PROFILE,
  runId: process.env.K4_BUILD_RUN_ID || 'manual:' + crypto.randomUUID(),
  prepare: async image => {
    if (!prepare) {
      const {createImageCloudflareClient} = await import('./lib/image-cloudflare-client.mjs');
      const {importedImagePreparer} = await import('./lib/prepare-imported-image.mjs');
      const client = createImageCloudflareClient(root, {apiToken: process.env.K4_IMAGE_RECONCILE_TOKEN});
      prepare = importedImagePreparer({root, client, native: policy.enabled});
    }
    console.log('[images] Preparing new imported ImageKey ' + image.id);
    return prepare(image);
  },
});
console.log(`[images] Trusted ${report.trustedImages} existing ImageKeys; prepared ${report.preparedNow.length} new; ${report.eventIds.length} import entries await publication. Zero R2 inventory scans.`);
