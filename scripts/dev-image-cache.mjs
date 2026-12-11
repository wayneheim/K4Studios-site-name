import { createDevImageMiddleware } from './lib/dev-image-cache.mjs';

// Vite's serve-only lifecycle keeps this out of production routes and bundles.
export function devImageCache() {
  return {
    name: 'k4-development-image-cache', apply: 'serve',
    async configureServer(server) {
      if (process.env.K4_DEV_IMAGE_CACHE === 'off') return;
      const handler = await createDevImageMiddleware({ root: server.config.root });
      server.middlewares.use((req, res, next) => { handler(req, res).then(handled => { if (!handled) next(); }).catch(next); });
    },
  };
}
