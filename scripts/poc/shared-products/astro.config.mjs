import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwind from '@astrojs/tailwind';
import path from 'node:path';
import { root, output } from './models.mjs';
export default defineConfig({
  root, srcDir: path.join(root, 'scripts/poc/shared-products/src'),
  publicDir: path.join(output, 'public'), outDir: path.join(output, 'dist'),
  cacheDir: path.join(output, 'cache'), output: 'static', site: 'https://www.k4studios.com', trailingSlash: 'never',
  integrations: [react(), tailwind()], build: { concurrency: 4 },
  vite: { resolve: { alias: { '@': path.join(root, 'src'), '@data': path.join(root, 'src/data') } },
    server: { watch: { ignored: ['**/tmp/**', '**/tmp_old_build/**', '**/.netlify/**'] } } },
});
