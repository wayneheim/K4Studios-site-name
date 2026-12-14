# Packet 5: defend links, collector FAQ, and indexing audit

Published December 13, 2026 at **9:19:59 p.m. EST**. Netlify deployment `6b1f5160b484c271deb9179a` replaces `6b1f49f2e745bc586b20a194`. Wayne approved the exact anchors and FAQ, implementation, and deployment within Tier R. Preview cleanup was limited to existing controls; no deploy configuration was edited.

Exactly **six existing physical HTML files** changed among **7,431 published files**. No URL, asset, template, routing rule, function, Worker, scheduled task, pricing file, sitemap file, or edition policy changed. All other published file paths and hashes match the previous deployment, including unrelated files whose working copies are dirty. All 29 function code hashes, configurations, schedules, and existing edge bundles were reused unchanged.

## Six defend links

None of these exact anchor/destination pairs was already live. Each is now present once in body copy, with its destination and section verified from ordinary served HTML.

| From | Exact anchor | Destination |
| --- | --- | --- |
| `/One-Image-Movie` | storytelling in contemporary Western art | `/Blog/what-is-contemporary-western-art#storytelling-in-contemporary-western-art` |
| `/One-Image-Movie` | cinematic Western art | `/western-storytelling-photography#cinematic-western-art` |
| `/Narrative-Western-Art` | narrative Western art | `/Blog/what-is-contemporary-western-art#narrative-western-art` |
| Western Narratives gallery | visual storytelling in Western art | `/western-storytelling-photography#visual-storytelling-western-art` |
| `/Engrained` | how to collect contemporary Western art | `/Blog/how-to-collect-contemporary-western-art#editions-explained-plainly` |
| Collector guide | One-Image Movie | `/One-Image-Movie` |

## Contemporary doorway FAQ

On `/Contemporary-Western-Art`, the visible question and answer match FAQPage schema word for word. Both derive from the same page-local FAQ object. Existing FAQ answers and metadata are preserved.

**Is contemporary Western art for sale at K4 Studios?**

Yes. Wayne Heim's contemporary Western art is sold artist-direct at K4 Studios in declared limited editions — the series is the tier, the size holds the edition — with Engrained Baltic birch pieces limited to five plus one artist proof. Prices and edition structure are stated on each piece and on the Editions & Series page.

## Preview indexing and edition audit

Existing controls already satisfy the packet's permitted mechanisms:

- Sampled immutable Netlify deployment hosts, including the new preview and historical deployments back to November 30, return **`X-Robots-Tag: noindex`**, with canonical links to the corresponding `https://www.k4studios.com` page.
- The `https://k4studios.netlify.app` site alias has **production canonicals**, without a noindex response header. This uses the packet's canonical-to-production alternative.
- Ordinary production pages and trailing-slash variants have production canonicals and retain their indexable robots directives, without a noindex response header.
- BaseLayout already normalizes production-build canonicals to the production origin. No shared template or deployment configuration was changed.

This is confirmation of existing controls on sampled surfaces, **not proof that every historical deployment was individually fetched or that indexed duplicates have disappeared**. Historical deployments are immutable and were not rewritten or deleted. An existing search result can persist until search engines revisit its noindex/canonical signals.

The checked production Engrained, Editions & Series, Engrained collection, and Western Cowboy Photography surfaces contain no conflicting current edition-of-50 claim. Production Engrained and Western Cowboy Photography state five plus one artist proof. The Editions & Series page retains Wayne's explicit historical `/50` explanation and early closure. That historical record was not rewritten. The reported stale current-edition preview wording was **not reproduced** in the sampled historical hosts; its exact original URL was not supplied. The prior packet 3 complete published-artifact audit also reported zero non-exempt current-edition-of-50 findings; only six approved HTML fragments changed in this release.

## Sitemap report only

The collector guide is present in `/blog-sitemap.xml`, with `lastmod` **2026-12-13**. Not all packet 1–4 pages carry fresh post-deploy dates:

| Pages | Served lastmod |
| --- | --- |
| Definition post; photography beginners guide | `2026-12-08T11:54:09-05:00` |
| Contemporary doorway; Western storytelling doorway; Western Narratives gallery | `2026-12-11T21:00:08-05:00` |
| Narrative Western Art; One-Image Movie | `2026-12-11T21:00:08-05:00` |
| Editions & Series | `2026-12-01T11:07:42-05:00` |
| Engrained | `2026-12-13T02:28:04.455Z` — December 12 in EST, before these packet releases |

The collector guide has the intended date, but earlier pages' sitemap dates do not represent the packet deployments. This is an outstanding hygiene finding. **No sitemap dates or structure were changed**, following item D's report-only instruction. Exact entries are preserved in the audit evidence.

## Verification and measurement limits

The isolated Astro build generated six static pages. The release used the verified previous physical artifacts and replaced only approved body/FAQ fragments, preserving all other bytes outside those fragments. Guide BlogPosting word count increased by the six added companion-link words; its excerpt and descriptions remain unchanged.

Local HTML, Netlify preview, and ordinary production checks passed: six exact body links and resolving fragment IDs, FAQ visible/schema equality and desktop/mobile controls, unchanged prices and descriptions, matching raw/hydrated content, real decoded photographs on all six pages, no missing compiled assets, and no attempted public Netlify function requests. Fresh 390px mobile contexts passed all six pages without horizontal overflow. All six ordinary trailing-slash URLs also passed after purge. The homepage returned 200. Existing SSR `/admin/GalleryDataSwapper` returned 200 with `no-cache` on the deployment host; the ordinary public route retained its existing 403 perimeter response. Authenticated admin execution was not tested.

**Inherited browser warnings:** One-Image Movie, Narrative Western Art, and Engrained each emitted React hydration warning #418. The identical warning on each route reproduced against the previous deployment. No introduced browser error was observed. This content-only release does not claim those inherited warnings are fixed.

The authorized Cloudflare purge succeeded for **12 explicit URLs in one batch**: the six changed pages and trailing-slash variants. No image or whole-site purge occurred. Ordinary public URLs were verified afterward without cache-bypass queries. The credential-free receipt is `.netlify/defend-page-purge.json`.

A fresh signed-out Google query for **One-Image Movie**, at **9:20:50 p.m. EST**, encountered an unusual-traffic challenge. No result order, duplicate presence, or AI answer was observable. Recrawl remains unverified. Packet 5's supplied #5 sweep baseline and earlier packet baselines are retained as supplied observations, not independently measured ranks. Post-recrawl observation of the sweep, preview duplicates, and packet 1–4 AI citations remains pending. A separate search-tool query surfaced the production One-Image Movie page but cannot establish the specified Google sweep order or post-recrawl movement. No further queries were forced through the challenge, and no schedule or instrumentation was added.

Evidence: [deployment](defend-cleanup-production-2026-12-13.json), [ordinary public checks](defend-cleanup-live-2026-12-13.json), [indexing, sitemap, fragment and mobile audits](defend-cleanup-audit-2026-12-13.json), [measurement record](defend-cleanup-measurement-2026-12-13.json). Detailed build logs, preview checks and screenshots remain in ignored `tmp/defend-release`. The build portion of the five-packet plan is complete; the stale lastmod finding and post-recrawl observations remain explicitly open. No packet 6 was created.

## Closing serving inventory

The six changed pages remain physical build-generated HTML served from the CDN. The guide retains `public, max-age=86400, must-revalidate`; the five other pages retain `public, max-age=3600, must-revalidate`. These existing cache policies were not shortened or changed. Public rendering demand is **visits/day × 0 Netlify calls/visit = 0 Netlify invocations/day**. Added transactional Netlify demand is **0/day**. No Cloudflare Worker or execution mechanism was added; existing image, analytics and commerce traffic was not remeasured or blended with Netlify. New scheduled executions: **Netlify 0/day; Cloudflare 0/day**.

All remaining SSR routes are listed below. Unmatched URLs retain physical CDN 404 handling; there is no catch-all SSR route.

| Remaining SSR lane / routes | Existing cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, `/admin/print/certificate/:certificateid` | Data Swapper deployment URL: `no-cache`; ordinary public perimeter: `private, max-age=0, no-store, no-cache, must-revalidate, post-check=0, pre-check=0`. Certificate source has no explicit override; authenticated effective policy was not measured. | One standing Wayne-only lane; 0 added/day. Complete measured daily volume/budget is unavailable. Prior December 7–8 accounting counted 0 administrative markers but truncated SSR history; it is not a complete daily budget. |
| `/api/cart/quote` | Existing SSR source: `no-store`. Prior ordinary public evidence: HTTP 410 perimeter response with a one-hour cache; not remeasured here. | Expected normal checkout calls: 0/day because checkout uses Cloudflare commerce. Direct traffic unmeasured; 0 added/day. |

Admin live reads and writes remain dynamic under the standing budgeted exception.
