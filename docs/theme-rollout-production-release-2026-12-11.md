# Theme rollout production release — December 11, 2026

Published to https://www.k4studios.com from the successful local production build.
Netlify deployment: `6b1c3b85607d6a6fca282776`.
[Deployment log](https://app.netlify.com/projects/k4studios/deploys/6b1c3b85607d6a6fca282776).

Includes the three theme packets, approved retirements, subsequent memberships and rating changes, Favorites-last, carousel selection and overrides, keyword links, landing layout changes and shared Featured Themes widgets. Every widget now derives brown/gray from each theme's source gallery using one resolver and stylesheet.

Build: all 28 pipeline stages passed in 167 seconds, including pricing, image, canonical-host, public-link, static-route and SSR guards. PowerShell returned a warning-related nonzero status for redirected output; the pipeline report and all stage results confirm success. Additional carousel/navigation/build-plan checks: 14 passed; preceding theme checks: 48 passed. Retained 1,490 previous hashed assets from four production deployments so cached HTML retains working module URLs.

Deployment completed successfully. Purged only 746 explicit affected HTML/data URLs in 25 batches using the dedicated saved purge credential. No full-site or image purge. The URL list is in ignored `tmp/changed-public-pages.txt`. Image import release acknowledgement completed with zero pending entries.

Post-purge checks used ordinary public URLs:

- [22 gallery widgets](gallery-theme-widgets-live-2026-12-11.json): exact own-gallery themes/links, brown/gray normal and hover palettes, heading color, More, desktop/mobile; nine no-theme galleries have no widget. Zero browser errors.
- [19 section widgets](landing-zone-theme-widgets-live-2026-12-11.json): correct source-scoped titles, URLs, colors, expansion and structured data; new mobile accordions work. Zero browser errors.
- [29 collection browsers](theme-rollout-live-release-2026-12-11.json): all gallery counts, all 117 rollout themes in packet order and Favorites last.
- [Carousels and photographs](section-carousel-live-2026-12-11.json): five Wild West visits confirm Night Raid first, eight gallery sources, cowboy/Native alternation, unique IDs and no neighboring matching collections. WWII starts in its largest gallery. Homepage has Lenore second. First three real photographs decode on home and Wild West. Zero public Netlify function requests in the monitored carousel checks; zero browser errors.

Serving inventory: touched public pages and theme views are physical build-generated HTML/data files. No new SSR routes, functions, request-time APIs, schedules or cache-policy changes. Added daily Netlify browsing/transaction invocations: 0/0; added daily Cloudflare invocations: 0.

Existing SSR inventory, confirmed from the new build's explicit routing manifest:

- Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId` and lowercase parameter alias. Existing Data Swapper no-cache behavior and certificate behavior without an explicit source cache override remain. Prior December 8 partial 24-hour accounting observed zero admin markers across 29 functions; that is incomplete and was not remeasured for this release. Expected daily activity remains Wayne-only; no new invocation volume is introduced.
- `/api/cart/quote`: SSR, cache: no-store. Expected active-checkout calls/day: 0 because checkout uses Cloudflare commerce; direct traffic remains unmeasured.

No catch-all SSR routing; unmatched URLs use the physical CDN 404 page. Local dev server remains running. No Git commit or Git push was performed.
