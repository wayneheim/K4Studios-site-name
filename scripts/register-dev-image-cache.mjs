import { createDevImageMiddleware } from './lib/dev-image-cache.mjs';

// Preloaded only by the Netlify Dev command, before redirects can hit production.
if (process.argv.includes('dev') && process.env.K4_DEV_IMAGE_CACHE !== 'off') {
  globalThis[Symbol.for('k4:development-image-cache')] = await createDevImageMiddleware();
}
