import {acknowledgeImageImportRelease, checkImageImportRelease} from './lib/image-import-build.mjs';
if (process.argv.includes('--check')) {
  await checkImageImportRelease(process.cwd());
  console.log('[images] Production release receipt matches the successful build.');
} else {
  const result = await acknowledgeImageImportRelease(process.cwd());
  console.log(`[images] Published ${result.acknowledged} import entries; ${result.remaining} remain pending.`);
}
