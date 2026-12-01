# Static Western Wall Art and mobile doorway grids

Western Wall Art now uses `prerender = true`, matching the other shared commercial and family doorway pages. Its content comes from repository gallery files and pricing data; no live API or personalized request data is required. No published theme links targeting this doorway were found. Collection `/all` theme links remain separate and retain their previously tested SSR/CDN-cache behavior.

The two grid image `sizes` attributes in each of `CommercialDoorwayAllPage.astro`, `FamilyDoorwayPage.astro`, and `Western-Fine-Art/index.astro` now describe two mobile columns. The old hint described a nearly full-width image below 520 px, causing unnecessarily large candidate selection. S/M source URLs, WebP readiness selection and JPEG fallback remain unchanged. Larger chapter/zoom image sizes are unaffected.

The built Western Wall Art file is `dist/Western-Wall-Art/index.html`. Local HTTP checks confirmed static delivery and an exact byte match with that file. Snapshots of Western Wall Art, Cowboy Wall Art, WWII Photography and Western Fine Art preserved page titles, canonical URLs, headings, card identities, structured data, and artwork `src`/`srcset` values. The mobile hints are the intended image-markup difference.

Eight local browser cases covered those four pages at 390 px/DPR 2 and 1350 px/DPR 2. Mobile grids remained two columns and selected predominantly S images; desktop grids used M. A rotating hero can leave an M candidate already loaded for reuse in a grid. Grid image URLs remained S/M, with JPEG fallback retained for unported images.

The unchanged VideoModalCta component still emits an existing React hydration warning on Western Wall Art and Cowboy Wall Art. Isolation reproduced that warning on the older SSR Western Wall Art baseline and the new static page; disabling the video island eliminated the warning. The source hash is unchanged and no other doorway islands produced runtime errors in those checks. This conversion does not claim that the pre-existing video warning is fixed.

The generic Merchant browser smoke checks now use the Narrative Color `/all` route for their SSR sample, since Western Wall Art is intentionally static. The SSR artifact guard and existing 3,088 legacy Merchant static pages and 8,108 variant pages remain required. The feed and product-sitemap hashes are preserved.

Evidence: `doorway-delivery-before-2026-11-30.json`, `doorway-delivery-local-2026-11-30.json`, `doorway-hydration-isolation-2026-11-30.json`, and the subsequent deployment/hosted receipts. Browser checks run locally with external requests blocked; grid images are synthetic fixtures with registry dimensions. Page content and local static delivery checks use the real built HTML.

This work does not activate production R2, deploy Cloudflare Workers, start the remaining image batch, or implement the missing real-view acquisition trigger.
