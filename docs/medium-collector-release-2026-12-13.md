# Medium & collector definitions — December 13, 2026

Published Hank packet 3 at **6:42:43 p.m. EST**, after Wayne approved “the copy as written and deploy.” Production deployment: [`6b1f2c8b2e72bd45b0707d9f`](https://app.netlify.com/projects/k4studios/deploys/6b1f2c8b2e72bd45b0707d9f). Previous deployment: `6b1f290654b0670a77824212`.

## Published content

- [Baltic Birch Art, Printed Into the Wood](https://www.k4studios.com/Engrained#baltic-birch-art): the two approved paragraphs appear verbatim after Engrained's lead intro and before the artwork grid. Its existing FAQ adds “What is Baltic birch art?” with the approved visible answer and matching FAQPage JSON-LD. The new material section links to the edition definition with the exact anchor “limited edition Western art prints.”
- [Limited Edition Western Art Prints](https://www.k4studios.com/Other/Series#limited-edition-western-art-prints): the approved paragraphs and three-item edition list appear verbatim after the intro, before the existing series list. A new visible collector FAQ and the existing Article's FAQPage schema share the approved “How are K4 Studios limited editions structured?” answer. The section links to the definition FAQ with the exact anchor “photo-based Western art.”
- [What is photo-based Western art?](https://www.k4studios.com/Blog/what-is-contemporary-western-art#photo-based-western-art): the approved FAQ follows “Can photography be contemporary Western art?” Visible answer and schema match word for word. Visible Updated date and Article dateModified both read December 13, 2026, matching this deployment date; the earlier packets were published on the same calendar date.
- The definition post's storytelling section links to Engrained's new fragment with “Baltic birch art.” The Contemporary doorway links to the new edition fragment with “limited edition Western art prints.” Each of the four required anchor/destination pairs occurs once on its originating page, in body copy.

Titles/H1s, every meta/Open Graph/Twitter/JSON-LD description layer, prices, edition policies, shared templates/components, routing, existing URLs, SSR, Workers, instrumentation, and schedules are unchanged.

## Edition-number preflight

Before editing, the current published `/Other/Series` physical HTML was verified against Netlify's file hash. It states Chronicle **11×17: 40**, **16×20: 30**, **20×24: 20**; Legend **30×40: 15**, **40×60: 5**; Engrained **5 plus 1 artist proof**. These numbered pools match the packet. No conflicting numbered pool was found, and no number was silently reconciled.

The existing page also reserves **one artist's proof in every offered paper size**. Those disclosures remain intact. The new approved copy explicitly names a proof at Chronicle 11×17 and Engrained, while omitting proof details for the other paper sizes; it does not state that those sizes have zero proofs. The existing legacy `/50` history paragraph remains unchanged. No policy, inventory, size restrictions, pool totals, price configuration, or checkout behavior was changed.

## Build and verification

The isolated four-page Astro build completed in **19.58 seconds**, generating four physical HTML files. Its log confirms all four routes and “Complete!” PowerShell reported a warning-related nonzero status; the build completed. Source-output and final-artifact checks compare the two sections and three FAQ answers directly with the supplied packet.

The release uses the verified build fragments with the previous deployment's physical HTML, each original checked against its published SHA-1. All bytes outside approved content fragments are preserved. Exactly **four HTML files** changed, with **zero added assets**. Every other published file is unchanged, including pricing, feeds, existing artwork, homepage, and draft exclusions. This excludes unrelated local data, pricing, analytics, and backend edits.

All **29 Netlify functions** retain their code hashes and configuration: names, routes, runtimes, invocation modes, build metadata, display names, generators, priorities, memory, and regions. Existing edge manifest/bundles and schedules are preserved. No function code or Worker was built or changed for this packet.

Preview and post-purge ordinary public browser checks passed for all four pages: exact H2s/fragments and position, both sections verbatim, three new visible FAQ answers equal to schema, FAQ controls, four exact body links and resolving fragments, existing edition numbers, unchanged descriptions and pricing tokens, matching dates, and three real decoded photographs per page. Fresh 390px mobile checks passed for both new sections and their FAQ answers, with no horizontal overflow. No attempted public Netlify function requests or new browser errors were observed.

**Existing browser issue:** `/Engrained` reports React hydration error **#418** on desktop. Fresh browser contexts reproduced the identical warning on both the previous deployment and the preview; the ordinary public page also retains it. The other three pages were clean in the comparison. Photographs, new text, and FAQ controls passed despite the inherited warning. It was recorded and left unchanged within this content-only packet. The evidence does not claim an error-free Engrained page.

Homepage returned HTTP 200. Existing SSR `/admin/GalleryDataSwapper` response matched the previous deployment byte for byte on deployment URLs, HTTP 200 with `no-cache`. Its ordinary public URL retained the existing HTTP 403 perimeter response; authenticated admin execution was not tested.

Cloudflare purge succeeded for exactly **eight HTML URLs** in one batch: the four changed canonical pages and their trailing-slash variants. No image or whole-site purge occurred. Ordinary public pages passed afterward without bypass queries.

Evidence: [production deployment](medium-collector-production-2026-12-13.json), [ordinary public checks](medium-collector-live-2026-12-13.json), [edition preflight, stale-copy audit, browser comparison, and fresh mobile checks](medium-collector-audit-2026-12-13.json). Detailed build/local/preview evidence and screenshots are in ignored `tmp/medium-collector-release`; the credential-free purge receipt is `.netlify/medium-collector-page-purge.json`.

## Stale-copy guard — report only

The audit checked the isolated four-page build (**4 HTML files + 287 other text assets**) and the complete effective published artifact (**4,823 HTML files + 2,410 JS/MJS/JSON/XML/CSS/TXT assets**), verifying final-file bytes against the deployment manifest. No applicable files were unavailable.

| Check | Current release findings |
| --- | --- |
| “limited to 50” / “edition of 50,” also checking “editions of 50” and normalized paragraph text | **0 non-exempt findings** |
| Netlify-host canonical, `og:url`, or `twitter:url` values | **0 findings** |
| Allowed legacy-history paragraph | **1**, `other/series/index.html`, line 134 of the final artifact: “Some legacy Engrained works were originally designated as editions of 50.” The paragraph explains early closure at five and is unchanged. |

No stale-copy or canonical corrections were made. This report describes the current build and published artifact, not historical Netlify preview deployments or search-engine cached copies.

## Search measurement

The [measurement record](medium-collector-citation-measurement-2026-12-13.json) preserves Wayne's supplied vantages: weak Baltic birch incumbents; marketplace-led limited-edition results; K4 #1–4 for photo-based Western art. These baselines were not independently remeasured here.

A fresh signed-out Google observation at **6:43 p.m. EST** for “Baltic birch art” met an unusual-traffic challenge. No result set or AI answer was observable. The other two queries were not reobserved after that challenge. Recrawl remains unverified; movement is **unmeasured for all three queries**, and post-recrawl observation remains pending. No schedule was created. Confirm surprising future movement in a second fresh window; SERP readings are a vantage, not ground truth.

## Closing serving inventory

All four changed public pages are physical build-generated HTML with **zero Netlify rendering-function invocations**. Existing public cache policy remains `public, max-age=3600, must-revalidate`; this packet changes no cache policy. Added Netlify browsing/transaction invocations: **0/0 per day**. Added Cloudflare application invocations: **0 per day**. Existing analytics, image delivery, and commerce traffic were not remeasured or blended with Netlify.

Every remaining SSR route is included below. Unmatched URLs retain physical CDN 404 handling; no catch-all SSR route exists.

| Remaining SSR lane / routes | Existing cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, `/admin/print/certificate/:certificateid` | Data Swapper deployment URL: `no-cache`; ordinary public perimeter: `private, max-age=0, no-store, no-cache, must-revalidate, post-check=0, pre-check=0`. Certificate source has no explicit override; authenticated effective policy was not measured. | One standing Wayne-only lane; 0 added/day. Complete measured daily volume/budget is unavailable. Prior December 7–8 accounting counted 0 administrative markers but truncated SSR history; it is not a complete daily budget. |
| `/api/cart/quote` | Existing SSR source: `no-store`. Prior ordinary public evidence: HTTP 410 perimeter response with a one-hour cache; not remeasured here. | Expected normal checkout calls: 0/day because checkout uses Cloudflare commerce. Direct traffic unmeasured; 0 added/day. |

Admin live reads and writes remain dynamic under the standing budgeted exception.
