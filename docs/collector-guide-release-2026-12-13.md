# Collector guide — December 13, 2026

Published **[How to Collect Contemporary Western Art](https://www.k4studios.com/Blog/how-to-collect-contemporary-western-art)** at **8:50 p.m. EST on December 13**, after Wayne explicitly approved the concept and exact copy for build and deployment. Netlify deployment: [`6b1f49f2e745bc586b20a194`](https://app.netlify.com/projects/k4studios/deploys/6b1f49f2e745bc586b20a194). Previous deployment: `6b1f2c8b2e72bd45b0707d9f`. The provider timestamp is December 14 in UTC; the release date here uses Wayne's America/New_York timezone.

## Published page and links

The guide uses the existing Collector Field Notes pattern: BaseLayout, LandingHeader, BlogJsonLd, a real existing Western photograph, article copy, FAQ, and SiteFooter. It is a physical prerendered HTML file. No shared template, component, routing pattern, SSR route, or registry structure changed.

Title/H1, both opening paragraphs, all six approved section headings, every approved paragraph, and all five checklist items are preserved verbatim. Three visible FAQ questions/answers match FAQPage JSON-LD word for word. K4 is disclosed as Wayne Heim's own studio and as artist-direct; no Santa Fe, Jackson, or Scottsdale storefront is implied. The page contains no self-ranking or investment claim.

The eight requested anchor/destination pairs are present once each in body copy:

| Origin | Exact anchor | Destination |
| --- | --- | --- |
| New guide opening | contemporary Western art | `/Blog/what-is-contemporary-western-art` |
| New guide | narrative Western art | `/Blog/what-is-contemporary-western-art#narrative-western-art` |
| New guide medium section | Engrained | `/Engrained#baltic-birch-art` |
| New guide editions section | limited edition | `/Other/Series#limited-edition-western-art-prints` |
| New guide closing | collecting fine art photography | `/Blog/collecting-fine-art-photography-beginners-guide` |
| Definition post storytelling section | how to collect contemporary Western art | New guide |
| Editions & Series edition section | how to collect Western art | New guide |
| Contemporary doorway | where to buy contemporary Western art | New guide |

Two short link notes supply the requested lowercase narrative anchor and photography companion anchor without changing the approved sentences. The photography beginners' guide also links back with “collecting contemporary Western art,” keeping the two guides distinct. The existing Collector Field Notes listing now includes the new guide. The static blog sitemap contains one new entry; its existing sitemap-index reference has an updated lastmod. No other sitemap entries or lastmods were changed in the released artifact.

## Static serving and cache policy

The new guide and its trailing-slash variant serve **`Cache-Control: public, max-age=86400, must-revalidate`**, verified on both the preview and ordinary public URLs after purging. This meets the standing full-day requirement for a new public route. No stale-while-revalidate or stale-if-error directive is set. New content appears through a source edit, build, publish, and targeted CDN purge; a visitor's browser can retain its copy for up to 24 hours.

The existing global HTML fallback is one hour. Rather than applying that fallback to a new page, this release adds exactly two guide-specific full-day header rules. The serving detail was flagged during preparation. The original published deployment configuration was reproduced and verified against its exact SHA-1 before appending those two rules. Parsed before/after comparison proves every original header rule, routing setting, build setting, and other configuration value is preserved. Corresponding rules were added to the existing source `netlify.toml` and `public/_headers` for future builds. No Cloudflare cache rule was changed.

The five existing HTML pages and both existing sitemap resources retain their previous policies. No under-24-hour policy, function-first loader, request-time API, public system endpoint, transaction expansion, or schedule was introduced. No Function Impact Statement exception was needed.

## Metadata and copy verification

The new page has one canonical and matching OG URL on `https://www.k4studios.com/Blog/how-to-collect-contemporary-western-art`, BlogPosting/FAQPage/Breadcrumb metadata, Collector Field Notes articleSection, and December 13 publication/modified dates.

The following five page-description copies are identical: **meta description, og:description, twitter:description, WebPage JSON-LD description, and BlogPosting JSON-LD description**:

> How to collect contemporary Western art: judge the work, medium, edition structure, and buying route, with K4 Studios disclosed as artist-direct.

All existing description copies, titles/H1s, canonical/OG URLs, FAQs, and pricing tokens on the five touched existing pages remain unchanged. The beginners' guide's existing article text is preserved apart from its reciprocal closing link; its derived word count was adjusted for that addition. Pricing configurations, edition rules, feeds, artwork files, and images were not republished or changed.

## Build and release evidence

The isolated six-page Astro build completed in **23.00 seconds** and generated six physical HTML files. The log confirms every route and “Complete!” PowerShell returned a warning-related nonzero status; the successful output was inspected before proceeding. Unrelated dirty supporting files were restored from HEAD in the temporary source copy, then only the packet's approved source overlays were applied. No full generator pipeline, remote build, backend build, or Worker deployment ran.

The new guide uses its built HTML and **six new reachable immutable assets**. Existing pages use the verified new link/card fragments with their prior published physical HTML, whose SHA-1s were checked against Netlify's manifest. The release adds **one HTML page**, changes **five existing HTML files**, changes **two existing sitemap files**, and appends **two new-page-only cache-header rules** to the verified serving configuration. Every other published file is preserved. The static generator already discovers new Astro pages; no sitemap-registry structure was changed.

All **29 Netlify functions** retain their code hashes, names, routes, runtimes, invocation modes, build metadata, display names, generators, priorities, memory, and regions. Existing edge bundles and schedules are unchanged.

Source-output, final-artifact, preview, and ordinary public checks passed for the complete approved guide and three FAQs. The preview and post-purge browser checks also verified all eight requested links, fragment targets, reciprocal guide link, Field Notes card, sitemap entry, the guide's real photograph, photographs on all five touched pages, working FAQ controls, and desktop/fresh-mobile layout. No horizontal overflow, browser page errors, missing compiled assets, or attempted public Netlify function requests were observed on those six pages.

Homepage returned HTTP 200 and its physical HTML is unchanged. Existing SSR `/admin/GalleryDataSwapper` response matched the previous deployment byte for byte on deployment URLs, HTTP 200 with `no-cache`. The ordinary public URL retained the existing HTTP 403 perimeter response; this does not verify authenticated admin execution.

Cloudflare purge succeeded for **14 explicit URLs in one batch**: the six affected page URLs and their trailing-slash variants, plus `/blog-sitemap.xml` and `/sitemap-index.xml`. No image or whole-site purge occurred. Ordinary public URLs passed afterward without bypass queries.

Evidence: [deployment](collector-guide-production-2026-12-13.json), [ordinary public checks](collector-guide-live-2026-12-13.json), [source isolation, artifact inventory, configuration/cache proof, metadata copies, and fresh-mobile checks](collector-guide-audit-2026-12-13.json). Detailed local/preview checks, build log, screenshots, and purge URL list are in ignored `tmp/collector-guide-release`. Credential-free purge receipt: `.netlify/collector-guide-page-purge.json`.

## Search measurement

Wayne's supplied baselines are preserved in the [measurement record](collector-guide-citation-measurement-2026-12-13.json), without presenting them as independently measured results. A fresh signed-out query for “how to collect Western art” at **8:52 p.m. EST** met Google's unusual-traffic challenge. No result set or AI answer was observable. The other two queries were not reobserved after that challenge.

Recrawl is unverified; movement is **unmeasured for all three queries**, and post-recrawl observation remains pending. No schedule or analytics instrumentation was added. After recrawl, check all three exact queries in fresh signed-out windows; confirm surprising movement with a second fresh-window check. SERP readings are a vantage, not ground truth.

## Closing serving inventory

The new guide is physical build-generated HTML, cache **24 hours**. The five changed existing pages and two existing sitemap resources remain physical build-generated HTML/XML with their prior cache policies. Public rendering costs **visits/day × 0 Netlify calls/visit = 0 Netlify invocations/day**. Added transactional Netlify demand is **0/day**. No new Cloudflare execution mechanism, Worker, endpoint, or schedule was added; existing visit-dependent analytics/image/commerce traffic was not remeasured or blended with Netlify. New scheduled executions: **Netlify 0/day; Cloudflare 0/day**.

Every remaining SSR route is included below. Unmatched URLs retain physical CDN 404 handling; no catch-all SSR route exists.

| Remaining SSR lane / routes | Existing cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, `/admin/print/certificate/:certificateid` | Data Swapper deployment URL: `no-cache`; ordinary public perimeter: `private, max-age=0, no-store, no-cache, must-revalidate, post-check=0, pre-check=0`. Certificate source has no explicit override; authenticated effective policy was not measured. | One standing Wayne-only lane; 0 added/day. Complete measured daily volume/budget is unavailable. Prior December 7–8 accounting counted 0 administrative markers but truncated SSR history; it is not a complete daily budget. |
| `/api/cart/quote` | Existing SSR source: `no-store`. Prior ordinary public evidence: HTTP 410 perimeter response with a one-hour cache; not remeasured here. | Expected normal checkout calls: 0/day because checkout uses Cloudflare commerce. Direct traffic unmeasured; 0 added/day. |

Admin live reads and writes remain dynamic under the standing budgeted exception.
