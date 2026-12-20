# Expedition image-only hover repair — December 15, 2026

Published for Echoes of the West, Fiddlers Green, and OBV Wild West at **12:33 p.m. EST on December 15, 2026**, including all 22 gallery pagination pages and the Expedition index. Revision: `b4060ec6a0af9b477ad6`, replacing `11c0d9c60af2c60207b7`. Publication receipt: `docs/expedition-hover-publication-2026-12-15.json`. Public verification passed.

The ordinary live Echoes URL referenced the older immutable Netlify build `6b122e6af77c67d95da74245`. Its saved HTML put `.image-meta` inside `.image-button`, and its JavaScript attached `pointerenter`/`pointerleave` to `.image-card`. Consequently the number and ID triggered expansion and belonged to the clickable preview control.

The current published Netlify build, `6b1f5160b484c271deb9179a` (December 13 Eastern), already contains the corrected component: metadata is a sibling of the image button, explicitly selectable, and pointer handlers belong to `.image-frame`. Recompile the saved refresh templates from that existing immutable build, retaining the current live gallery data. This updates future automatic refreshes as well as the current saved pages. No Netlify build, site deployment, Worker deployment, credential modification, or schedule/cache-policy change is required.

Added a compiler guard that refuses built cards whose metadata is inside the button. The compiler test covers acceptance of the corrected layout and rejection of the older layout. Added `scripts/verify-expedition-hover.mjs` for prepared-page and ordinary-public-URL browser checks, including real SmugMug photographs, image expansion, metadata hover, selectable numbers/IDs, and released-photo overlays. Run without arguments for prepared HTML; pass `https://www.k4studios.com` for public HTML.

## Validation

- Template compiler regression test: passed, including rejection of the old nested metadata layout.
- All 22 downloaded gallery templates passed the new compiler guard.
- Asset pinning and immutable-origin tests passed. An existing, unrelated assertion in `expedition-template-assets.test.mjs` expects the two host redirects at the beginning of the already-modified `public/_redirects`; the current file starts with an artwork redirect. That redirects file was not changed for this repair.
- Prepared-page browser checks: **22/22 passed**, including real photographs, image expansion, metadata hover, selectable numbers/IDs, and released-image overlays. Evidence: `tmp/expedition-hover/preflight.json`.
- Purged **47 explicit URLs in two successful batches**: 23 affected pages with trailing-slash variants, plus the revision JSON URL. Existing dedicated current-user DPAPI credential; no token import, whole-site purge, image purge, or cache-rule change. Receipt: `.netlify/expedition-hover-page-cache-purge-2026-12-15.json`.
- Ordinary-public-URL HTTP checks: **66/66 passed**, covering affected pages, trailing slashes, the revision URL, and all normal `?page=N` pagination links. Each response contains the published revision; every gallery caption is outside its image control. Evidence: `tmp/expedition-hover/public-http.json`. No cache-bypass query is used.
- Ordinary-public-URL browser checks: **22/22 passed**, including real photographs, image-only expansion, selectable image numbers and IDs without opening previews, and released-image overlays remaining hidden over metadata. Evidence: `tmp/expedition-hover/public.json`.
- Read back the published automatic-refresh templates: **all three galleries / 22 templates passed**, with metadata outside image controls and assets pinned to the corrected immutable build. No refresh Worker was invoked. Evidence: `tmp/expedition-hover/published-templates.json`.

## Closing serving inventory

The affected Expedition pages use saved HTML delivered through the existing Edge routing lane; they do not render with SSR or fetch SmugMug at visitor request time. Existing approved snapshot policy remains `public, max-age=0, s-maxage=60, must-revalidate`, without stale-while-revalidate; the current complete build snapshot remains the cold-edge failure fallback. SmugMug freshness continues through the existing automatic refresh and requires no new site publish.

Added daily invocations: Netlify browsing **0**, Netlify transactions **0**, Cloudflare browsing **0**, Cloudflare transactions **0**. Existing Cloudflare refresh schedule remains once per five minutes: 12/hour × 24 hours = **288 scheduled executions/day**, before retries/manual activity. Existing Netlify scheduled refresh executions: **0/day**. Existing Netlify Edge routing uses its separate meter, unchanged and not remeasured. Updating saved HTML/templates uses one-time R2 administration; it does not deploy or invoke the refresh Worker.

No site runtime or SSR routing changes are part of this release. The existing five routed SSR patterns in `.netlify/ssr-routing-budget.json` remain the following two lanes:

| Existing lane / routes | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, and lowercase parameter alias | Existing Data Swapper source: `no-cache`; previous perimeter evidence: private/no-store/no-cache. Certificate source has no explicit override. Authenticated policies not remeasured here. | One Wayne-only administrative budget; zero added volume. A complete measured daily total is unavailable; no new measurement or invented cap. |
| `/api/cart/quote` | Existing SSR endpoint: `no-store`; previous production perimeter evidence: 410 with one-hour cache, not remeasured here. | Expected normal checkout calls: 0 because checkout uses Cloudflare commerce. Direct traffic unmeasured; zero added calls. |

Unmatched URLs retain the physical CDN 404 page. Admin live data and writes remain dynamic.
