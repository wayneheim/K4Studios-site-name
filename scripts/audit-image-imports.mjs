import {auditImageImportBuild} from './lib/image-import-build.mjs';
import {namedImagePlan} from './lib/named-image-plan.mjs';
const root = process.cwd(), plan = await namedImagePlan(root, {includePictureShows: true});
const report = await auditImageImportBuild(root, process.env.K4_BUILD_RUN_ID, {images: plan.images});
console.log(`[images] Import metadata verified locally; ${report.preparedNow.length} new ImageKeys. Full reference inventory is manual: npm run audit:images:full.`);
