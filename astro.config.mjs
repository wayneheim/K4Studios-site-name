import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import netlify from '@astrojs/netlify';
import tailwind from '@astrojs/tailwind';
import path from 'path';
import { generateCollectionStaticViews } from './scripts/generate-collection-static-views.mjs';
import { generateExpeditionSnapshots } from './scripts/generate-expedition-snapshots.mjs';
import fs from 'node:fs';
import { loadEnv } from 'vite';
import {detectBuildResources} from './scripts/lib/build-resources.mjs';
import {galleryOrdererDev} from './scripts/gallery-orderer-dev.mjs';
import {devImageCache} from './scripts/dev-image-cache.mjs';

// Exclude admin pages from production build
const isProduction = process.env.NODE_ENV === 'production' || process.argv.includes('build');
// Refuse a production bundle whose cart cannot reach the checkout service.
// Vite includes .env.local and process overrides, including Netlify's build env.
if (isProduction && !loadEnv('production', process.cwd(), 'PUBLIC_K4_COMMERCE_API_BASE').PUBLIC_K4_COMMERCE_API_BASE?.trim()) {
  throw new Error('PUBLIC_K4_COMMERCE_API_BASE is required for a production build. Checkout would be disconnected.');
}
if (isProduction) await generateCollectionStaticViews();
if (isProduction) await generateExpeditionSnapshots();
const excludePatterns = isProduction ? ['src/pages/admin/**/*'] : [];
const SMUGMUG_ASSET_ORIGIN = ['https://photos', 'smugmug', 'com'].join('.');
const buildConcurrency = detectBuildResources().astroConcurrency;
// Git-ignored build snapshots still get watched by Vite. On Windows, watching
// hundreds of thousands of temporary files can starve module loading for minutes.
const devWatchIgnored = [
  'tmp',
  'tmp_old_build',
  'local-backups',
  'bks',
  'Public - Copy',
  '_archive',
  '.cache',
  'artifacts',
  'dist',
  '.wrangler',
].map(directory => `${path.resolve(directory).replaceAll('\\', '/')}/**`);

const smugMugAssetUrlPattern =
  /https:\/\/photos\.smugmug\.com\/[^"'`\\\s),}]+\/(i-[A-Za-z0-9]+)\/[^"'`\\\s),}]+\/(S|M|L|XL|X2|O|Ti)\/[^"'`\\\s),}]+/g;

const sizeMap = {
  S: 's',
  M: 'm',
  L: 'l',
  XL: 'xl',
  X2: 'l', // Captured X2 URLs are never published as X2 display sources.
  O: 'src',
  Ti: 's',
};
// Expedition album photos are outside the curated image proxy registry.
// Retain their existing public SmugMug image delivery URLs in compiled chunks.
const expeditionSnapshot = JSON.parse(fs.readFileSync(new URL('./src/data/Other/Expeditions/gallerySnapshots.generated.json',import.meta.url)));
const expeditionImageIds = new Set(Object.values(expeditionSnapshot.galleries).flatMap(gallery=>gallery.images.map(image=>'i-'+image.key)));

function sanitizeSmugMugAssetUrls() {
  return {
    name: 'k4-sanitize-smugmug-asset-urls',
    enforce: 'post',
    renderChunk(code) {
      if (!code.includes(SMUGMUG_ASSET_ORIGIN)) return null;

      const sanitized = code.replace(smugMugAssetUrlPattern, (_url, imageId, size) => {
        if (expeditionImageIds.has(imageId) && size !== "X2") return _url;
        return `/img/${imageId}/${sizeMap[size] || 'm'}.jpg`;
      });

      return sanitized === code ? null : { code: sanitized, map: null };
    },
  };
}

export default defineConfig({
 site: 'https://www.k4studios.com',   // 👈 Add this
  // Enforce no trailing slashes for routes
  trailingSlash: 'never',

  // Netlify adapter requires server output for SSR routes and dynamic admin/tools pages.
  output: 'server',
  adapter: netlify(),
  server: {
    allowedHosts: ['.trycloudflare.com', 'editorpro-dev.k4studios.com', 'localhost', '127.0.0.1'],
  },
  integrations: [
    react(),
    tailwind(),  // <-- Tailwind goes here!
  ],
  // Exclude admin utilities from production builds (dev-only)
  ...(excludePatterns.length > 0 && { exclude: excludePatterns }),
  ...(Number.isFinite(buildConcurrency) && buildConcurrency > 1 && {
    build: {
      concurrency: buildConcurrency,
    },
  }),
  vite: {
    plugins: [sanitizeSmugMugAssetUrls(), galleryOrdererDev(), ...(!isProduction ? [devImageCache()] : [])],
    optimizeDeps: {
      entries: ['src/pages/admin/**/*.astro', 'src/components/GalleryEditorPro.jsx'],
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        '@astrojs/react/client.js',
        'framer-motion',
        'lucide-react',
        'react-router-dom',
      ],
    },
    resolve: {
      ...(!isProduction && { dedupe: ['react', 'react-dom'] }),
      alias: {
        '@': path.resolve('./src'),
        '@components': path.resolve('./src/components'),
        '@layouts': path.resolve('./src/layouts'),
        '@data': path.resolve('./src/data'),
        '@styles': path.resolve('./src/styles'),
      }
    },
    server: {
      host: true,
      watch: {
        ignored: devWatchIgnored,
      },
      // Keep Astro on the default dev port so Netlify Dev can proxy correctly.
      // (netlify.toml [dev].targetPort = 4321)
      port: 4321,
      strictPort: true,
      origin: 'http://localhost:4321',
      // Infer HMR's host, port and ws/wss from the requesting browser URL.
      allowedHosts: ['.trycloudflare.com', 'editorpro-dev.k4studios.com', 'localhost', '127.0.0.1']
    }
    // No need for plugins: [tailwindcss()]!
  }
});
