# Engrained production release — December 12, 2026

Published with Wayne's explicit authorization to build, publish, and purge the affected cached pages. Netlify deployment `6b1e05560c92b83ac2bea063` became live at **9:42:23 p.m. EST on December 12** (`2026-12-13T02:42:23.088Z`). Previous deployment: `6b1d578520d74f45c2d60bc9`.

[Live Engrained collection](https://www.k4studios.com/Other/K4-Select-Series/Engrained/Engrained-Series/all) · [Landscapes](https://www.k4studios.com/Other/K4-Select-Series/Engrained/Engrained-Series/all?theme=landscapes-engrained) · [Netlify deployment](https://app.netlify.com/projects/k4studios/deploys/6b1e05560c92b83ac2bea063)

## Released behavior

Engrained keeps its own artwork URLs, wood-border photographs, chapter/grid navigation, and individual artwork sizes and prices. Restored access to the existing order dialog, including its original other-series section below the wood-edition card. The shared modal layout and wording were preserved after comparison with the earlier implementation.

Removed all 47 Engrained listings from Merchant inventory, feeds, shared paper ProductGroups, and canonical-link rewriting. Compared the new feed with the actual previous production deployment: 8,158 → 8,111 records, exactly 47 Engrained removals, every retained record unchanged in every field.

Added the “Landscapes” theme to Engrained chapters 12–20 inclusive, preserving chapter order: Arizona Sunset at the Bend; Aspens; Buffy; Cotton Candy - Jackson Hole, Wyoming; The Mill, Still Kept; In the Weeds; Moral High Ground; Upper Yellowstone Falls; Mormon Row – Sunset Solitude. The existing “Lore & Legacy” theme remains unchanged.

## Build, deployment, and purge

- All 28 focused regression checks passed. The full build passed all 28 pipeline stages and pricing/static/SSR guards in 173.65 seconds.
- All 9,126 eligible paper Merchant variants passed the full generated HTML/schema/cart audit. The Landscapes saved HTML view exists, and all 47 built Engrained chapter canonicals retain their wood artwork identity.
- Retained 1,899 old hashed assets from five deployment sources so cached HTML can load its original modules.
- Netlify confirmed upload completion and “Deploy is live!” for 7,315 files, the existing 29 functions, and the existing three edge functions. One function bundle and one edge bundle changed; no new functions or endpoints were added. The shell returned a warning-related nonzero status, but CLI success messages and the current published Netlify metadata independently confirmed success. No deploy retry was performed.
- The standard release process purged 17 explicit public release-data URLs and acknowledged zero pending image imports.
- Dedicated saved DPAPI page-purge credential purged **420 explicit URLs in 14 successful batches**: 206 affected pages plus slash variants and legitimate collection theme query variants. Scope: 101 Engrained pages/aliases/saved views, 49 pages containing repaired Engrained artwork links, and 56 linked paper chapter pages. No whole-site or image purge; no credential import, cache-rule changes, or Worker deployment.

## Live verification after purging

All 47 ordinary public Engrained artwork URLs returned HTTP 200 with their own wood canonical, wood image ID, and no shared Merchant selection payload. The ordinary `/all` page exposes Landscapes; the saved theme view is present. The live feed contains 8,111 records and zero Engrained listings. A linked regular chapter retains its paper offers. Homepage and bare-host-to-www canonical checks passed. No cache-bypass query was used.

Twelve live browser cases passed at 1440px and 390px: the three reported artwork examples, gallery entry, inline grid navigation, and exact nine-member Landscapes filtering. Real wood photographs loaded, individual prices appeared in the original dialog, the other-series section was present, and the page-top selected-print strip was absent. Zero page errors and zero attempted function/API requests were recorded in these Engrained checks; interception prevented accidental function calls.

A separate live browser check loaded a real Expedition photograph from its preserved SmugMug URL (`i-Dw9TGRH`, 333 × 450), confirming the full build did not replace that delivery with an unregistered image-proxy path.

Local evidence: `tmp/engrained-release-live-http.json`, `tmp/engrained-release-live-browser.json`, `tmp/engrained-release-feed-comparison.json`, `tmp/engrained-release-expedition-photo.json`, `tmp/engrained-release-purge-scope.json`, `.netlify/engrained-release-page-cache-purge.json`, `.netlify/build-pipeline.json`, and the corresponding ignored release logs. No Git commit or push was performed.

## Closing serving inventory

Released public browsing pages and saved theme views are physical build-generated HTML/data files: zero Netlify function invocations. Added daily Netlify browsing/transaction invocations: **0/0**. Added daily Cloudflare invocations from new application behavior: **0**; existing image, analytics, and transactional traffic remain separate and were not remeasured. No new schedule, request-time public API, SSR route, or cache policy was introduced.

The published build retains exactly the five explicit SSR path patterns in `.netlify/ssr-routing-budget.json`, grouped into the two existing lanes below:

| Lane / routes | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, and lowercase parameter alias | Existing Data Swapper source: `no-cache`. Previous production perimeter evidence: private/no-store/no-cache. Certificate source has no explicit cache override. Effective authenticated policies were not remeasured. | One existing Wayne-only administrative budget; zero added volume. A complete measured daily total is unavailable. Earlier partial-day zero observations are not a measured daily budget or cap. |
| `/api/cart/quote` | Existing SSR source: `no-store`. Prior ordinary production URL evidence: existing 410 perimeter response, one-hour cache; not remeasured in this release. | Expected normal checkout calls: 0 because checkout uses Cloudflare commerce. Direct traffic unmeasured; zero added calls. |

No catch-all SSR route. Unmatched URLs retain the physical CDN 404 page. Admin live reads and writes remain dynamic under the standing budgeted exception.
