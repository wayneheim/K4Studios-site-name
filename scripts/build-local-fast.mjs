// Keep the familiar command; use the canonical complete pipeline.
import { runCompleteLocalBuild } from './build-local-complete.mjs';
runCompleteLocalBuild({ fastSanitize: true }).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
