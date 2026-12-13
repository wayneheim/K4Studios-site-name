# Definition-outright batch — December 13, 2026

Published Hank packet 2 at **6:25:33 p.m. EST**, after Wayne explicitly approved “the copy as written and deploy.” Production deployment: [`6b1f290654b0670a77824212`](https://app.netlify.com/projects/k4studios/deploys/6b1f290654b0670a77824212). Previous deployment: `6b1f2536262970c1c0294da7`.

## Published content

- The definition post adds [What is narrative Western art?](https://www.k4studios.com/Blog/what-is-contemporary-western-art#narrative-western-art) immediately after “What is contemporary Western art?” and [What does reimagining the American West mean?](https://www.k4studios.com/Blog/what-is-contemporary-western-art#reimagining-the-american-west) immediately after its existing re-imagining FAQ. The existing FAQ data supplies both visible answers and FAQPage JSON-LD; page-local markup supplies stable fragment IDs. Visible Updated date and Article dateModified both read December 13, 2026, matching this deployment date. Packet 1 was published on the same calendar date, so these date values already matched.
- Western Storytelling Photography adds [Visual Storytelling in Western Art](https://www.k4studios.com/western-storytelling-photography#visual-storytelling-western-art) and [Cinematic Western Art](https://www.k4studios.com/western-storytelling-photography#cinematic-western-art), verbatim and in that order after “THE MOMENT HOLDS,” before the first artwork grid. Its existing FAQ now includes the exact approved “What is Western art that tells a story?” answer, shared by visible copy and schema.
- Four body links use the exact requested anchors: definition storytelling section → B1 (“visual storytelling in Western art”); Armature opening → A2 (“reimagining the American West”); Contemporary doorway → B2 (“cinematic Western art”); Western Narratives definition area → A1 (“narrative Western art”). Each required anchor/destination pair appears once on its originating page.

No new URL, title/H1 change, description change, shared template/component change, routing change, SSR change, request-time API work, Worker deployment, instrumentation, or scheduled work was introduced.

## Build and release verification

The isolated five-page Astro build completed in **18.96 seconds**, generating five physical HTML pages. The log confirms all five routes and “Complete!” PowerShell reported a warning-related nonzero status; the build completed. Source-output checks compare both approved sections and all three new FAQ answers directly with the supplied packet, rather than restating implementation constants as expectations.

The final release uses the verified content fragments from that build with the previous deployment's physical HTML. Each original file was checked against Netlify's published SHA-1 manifest before editing. All bytes outside the approved content fragments remain from those verified artifacts. This excludes unrelated local data, pricing, and backend edits. The final manifest changes exactly **five HTML files**, adds **zero assets**, and preserves every other published file, including homepage, pricing, feeds, existing artwork, and draft exclusions.

All **29 Netlify functions** retain their code hashes, names, routes, runtimes, invocation modes, build metadata, display names, generators, memory, regions, and priorities. Edge manifest/bundles and schedules are preserved. Existing backend code was reused; no function code was built or changed for this packet.

Preview and post-purge ordinary public browser checks passed for all five pages:

- Both new H2s, fragment IDs, verbatim section copy, and position before the first grid.
- All three new visible FAQ answers equal FAQPage JSON-LD word for word, with both definition FAQs in the requested order. Existing FAQ answers are preserved. New FAQ controls open correctly; the doorway FAQ was also checked in a fresh mobile context.
- Four exact-anchor body links and their existing-page/fragment destinations.
- Matching December 13 visible/schema dates and unchanged title/H1, meta description, Open Graph description, Twitter description, and every JSON-LD description copy.
- Desktop/mobile rendering, no horizontal overflow in the fresh mobile context, and **three real decoded photographs on each of the five pages**. No browser page errors or attempted public Netlify function requests were observed.
- Homepage HTTP 200. Existing SSR `/admin/GalleryDataSwapper` response matched the prior deployment byte for byte on deployment URLs, HTTP 200 with `no-cache`. The ordinary public URL retained its existing HTTP 403 perimeter response; authenticated admin execution was not tested.

Cloudflare purge succeeded for exactly **ten explicit HTML URLs** in one batch: the five changed canonical pages and their trailing-slash variants. No image or whole-site purge occurred. All ordinary public pages passed afterward without bypass queries. Cloudflare's existing email obfuscator changes one unchanged older FAQ's transport HTML; the browser restores its email. Checks decode only explicit `data-cfemail` nodes when comparing that older answer. The three new FAQ answers remain exact in raw and hydrated HTML.

Evidence: [deployment](definition-outright-production-2026-12-13.json), [ordinary public checks](definition-outright-live-2026-12-13.json). Build log, source/local/preview checks, SHA-1 manifest proof, desktop/mobile screenshots, and the ten-URL purge list are in ignored `tmp/definition-outright-release`. Credential-free purge receipt: `.netlify/definition-outright-page-purge.json`.

## Search measurement

The packet's six supplied baseline vantages are preserved in the [measurement record](definition-outright-citation-measurement-2026-12-13.json). They were supplied by Wayne and were not independently remeasured here.

A fresh signed-out Google observation at **6:27 p.m. EST** for “what is narrative Western art” met an unusual-traffic challenge. No result set or AI answer was observable. The other five queries were not reobserved after that challenge. Recrawl is unverified, and movement remains **unmeasured for all six queries**. The post-recrawl observations remain pending; no schedule was created.

After recrawl, observe all six exact queries in fresh signed-out windows and record positions and definition/AI citations where present. Confirm surprising movement in a second fresh window. SERP readings are a vantage, not ground truth.

## Closing serving inventory

All five changed public pages are physical build-generated HTML served without Netlify rendering-function invocations. Existing public cache policy remains `public, max-age=3600, must-revalidate`; this packet changes no cache policy. Added Netlify browsing/transaction invocations: **0/0 per day**. Added Cloudflare application invocations: **0 per day**. Existing analytics, images, and commerce meters were not remeasured or blended with Netlify.

Every remaining SSR route is included below. Unmatched URLs retain physical CDN 404 handling; there is no catch-all SSR route.

| Remaining SSR lane / routes | Existing cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, `/admin/print/certificate/:certificateid` | Data Swapper deployment URL: `no-cache`; ordinary public perimeter: `private, max-age=0, no-store, no-cache, must-revalidate, post-check=0, pre-check=0`. Certificate source has no explicit override; authenticated effective policy was not measured. | One standing Wayne-only lane; 0 added/day. Complete measured daily volume/budget is unavailable. Prior December 7–8 log accounting counted 0 administrative markers but truncated SSR history; that observation is not a complete daily budget. |
| `/api/cart/quote` | Existing SSR source: `no-store`. Prior ordinary public evidence: HTTP 410 perimeter response with a one-hour cache; not remeasured here. | Expected normal checkout calls: 0/day because checkout uses Cloudflare commerce. Direct traffic unmeasured; 0 added/day. |

Admin live reads and writes remain dynamic under the standing budgeted exception.
