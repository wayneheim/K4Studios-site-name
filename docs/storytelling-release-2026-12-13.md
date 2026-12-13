# Storytelling in Contemporary Western Art — December 13, 2026

Published Wayne's signed-off Hank packet at **4:34:46 p.m. EST on December 13**, Netlify deployment `6b1f0ea1d7461c7a03ac4215`. Previous production deployment: `6b1e05560c92b83ac2bea063`.

[Live section](https://www.k4studios.com/Blog/what-is-contemporary-western-art#storytelling-in-contemporary-western-art) · [Deployment](https://app.netlify.com/projects/k4studios/deploys/6b1f0ea1d7461c7a03ac4215)

The packet's later amendment was published at **6:08:20 p.m. EST**, adding “contemporary Western storytelling” once in the contrast paragraph. See the [amendment release and current deployment](storytelling-amendment-release-2026-12-13.md) for verification and the closing serving inventory.

The definition post now carries the approved section verbatim, after its opening definition and before “Can photography be contemporary Western art?” Its stable H2 fragment is `storytelling-in-contemporary-western-art`. The existing canonical One-Image Movie page is `/Other/One-Image-Movie`. The Mountain Outlaw essay is linked; its text is not reproduced.

The new FAQ follows “Does contemporary Western art abandon Western history?” One existing FAQ source supplies visible copy and FAQPage JSON-LD. The visible Updated date and Article dateModified both read December 13, 2026. Title/H1 and every existing meta, Open Graph, Twitter, and JSON-LD description remain unchanged. Each of Contemporary Western Art, Western Storytelling Photography, and Armature contains exactly one body link with the required lowercase anchor and fragment destination.

## Release and verification

- Built only the four affected pages as physical HTML using an isolated Astro build and existing components. Build completed successfully in 19.44 seconds. PowerShell returned a warning-related nonzero status; the log confirms all four generated pages and “Complete!” The full generator pipeline was not run for this content-only packet.
- The preview file audit retains every other published public file, including the homepage, pricing, feeds, collection data, and existing artwork. Four HTML files changed; immutable assets were added. The CLI regenerated its internal edge manifest. Existing backend source was retained; all 29 function names, routes, runtimes, invocation modes, build metadata, priorities, memory, regions, and schedules passed before/after comparison. No Worker deployment occurred.
- Local checks derive expected copy and FAQ directly from the supplied packet, then compare normalized visible text word for word. They compare all description layers and titles with ordinary production HTML captured before release.
- Preview and post-purge ordinary public browser checks passed for all four pages: raw HTML content/schema, hydrated content, required links, dates, desktop/mobile target rendering, opened FAQ, and three decoded photographs per page. Zero browser page errors and zero attempted public Netlify function requests were observed. Mountain Outlaw, Armature, and One-Image Movie return HTTP 200.
- Homepage returns HTTP 200 and its physical HTML is unchanged. The existing admin SSR route `/admin/GalleryDataSwapper` returns the same response byte for byte on the previous and new deployment URLs, HTTP 200 with `no-cache`. Its ordinary public URL retains the prior HTTP 403 perimeter response. This does not prove authenticated admin tool execution.
- Purged exactly **eight explicit HTML URLs** in one successful Cloudflare batch: four affected canonical pages and their trailing-slash variants. The dedicated saved DPAPI credential was used with current-user permissions. No image or whole-site purge occurred. Ordinary public URLs passed afterward without bypass queries. Cloudflare's existing font optimization changes raw transport bytes; article content, descriptions, and schema match the verified files.

Evidence: [production](storytelling-production-release-2026-12-13.json), [ordinary public checks](storytelling-live-2026-12-13.json). Detailed local/preview checks, file audit, screenshots, build log, and eight-URL purge list are in ignored `tmp/storytelling-release`; the credential-free purge receipt is `.netlify/storytelling-page-purge.json`. Unrelated workspace changes are outside this release and commit.

## Citation measurement

The packet's supplied baseline is recorded in [measurement evidence](storytelling-citation-measurement-2026-12-13.json): Altamira leads the definition; K4 supplies the cinematic in-between bullet and appears third in the source rail. That baseline was supplied by Wayne, not independently remeasured here.

A fresh signed-out Google query immediately after release met an unusual-traffic challenge. No AI answer was observable. Recrawl has not been verified; citation movement is **unmeasured**, and the post-recrawl check remains pending. After recrawl, record the lead-definition citation, K4 citation positions, and source-rail membership for the same query. Confirm surprising movement in a second fresh window; SERP readings are a vantage, not ground truth. No scheduled work or analytics instrumentation was added.

## Closing serving inventory

All four released public pages are physical build-generated HTML: **zero Netlify browsing invocations**. Added daily Netlify browsing/transaction invocations: **0/0**. Added daily Cloudflare invocations from new application behavior: **0**. Existing image delivery, analytics, and commerce traffic remain separate and were not remeasured. Public pages retain their existing `public, max-age=3600, must-revalidate` policy; this release changes no cache policy.

The published deployment retains exactly these five SSR patterns, grouped into the two existing lanes:

| Remaining SSR lane / routes | Existing cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, `/admin/print/certificate/:certificateid` | Data Swapper deployment URL: `no-cache`; ordinary production perimeter: `private, max-age=0, no-store, no-cache, must-revalidate, post-check=0, pre-check=0`. Certificate source has no explicit override; authenticated effective policy was not measured. | One standing Wayne-only budget, zero added volume. A complete measured daily total is unavailable; partial-day observations are not a daily budget. |
| `/api/cart/quote` | Existing SSR source: `no-store`. Prior ordinary public evidence: HTTP 410 perimeter response with a one-hour cache; not remeasured here. | Expected normal checkout calls: 0 because checkout uses Cloudflare commerce. Direct traffic is unmeasured; zero added calls. |

No catch-all SSR route; unmatched URLs retain physical CDN 404 handling. Admin live reads and writes remain dynamic under the standing budgeted exception.
