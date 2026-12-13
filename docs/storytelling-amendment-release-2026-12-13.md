# Contemporary Western storytelling amendment — December 13, 2026

Published the packet's December 13 amendment at **6:08:20 p.m. EST**. Production deployment: [`6b1f2536262970c1c0294da7`](https://app.netlify.com/projects/k4studios/deploys/6b1f2536262970c1c0294da7), following the [original packet release](storytelling-release-2026-12-13.md).

[Live section](https://www.k4studios.com/Blog/what-is-contemporary-western-art#storytelling-in-contemporary-western-art)

Added this sentence at the end of the contrast paragraph: “This is contemporary Western storytelling in a single frame.” The exact phrase appears once in the section's visible text. The original approved copy remains intact. Visible Updated date and Article dateModified remain December 13, 2026, matching this deployment date. No descriptions, title, H1, templates, components, routes, registries, cache policies, functions, Workers, or schedules changed.

## Build, release, and verification

- An isolated one-page Astro build generated and verified the amendment. Its log confirms one page built in 18.87 seconds and “Complete!” PowerShell reported a warning-related nonzero status; the build completed.
- The final release artifact applies only the verified sentence to the prior published physical HTML, whose SHA-1 matches Netlify's published file manifest. Removing that sentence restores the original HTML byte for byte. This preserves the existing generated page and all its assets. The final deployment manifest changes one HTML file, adds zero assets, and retains every other published file, including pricing, feeds, homepage, and artwork. Unrelated local edits were excluded.
- Preview and post-purge ordinary public browser checks passed on all four packet pages. Checks cover raw HTML and hydrated content, approved copy plus the amendment, one occurrence of the synonym, section position, FAQ visible text/schema equality, December 13 dates, every existing description layer, titles/H1s, three exact inbound anchors and fragment destinations, and all three required outbound links. Desktop/mobile target rendering and three real decoded photographs on each page passed. No browser page errors or attempted public Netlify function requests were observed.
- Homepage returned HTTP 200. Existing `/admin/GalleryDataSwapper` SSR response matched the previous deployment byte for byte, HTTP 200 with `no-cache`. Its ordinary public URL retained the existing HTTP 403 perimeter response; this does not verify authenticated admin execution.
- All 29 Netlify function code hashes, routes, runtimes, invocation modes, build metadata, priorities, memory, and regions match the prior deployment. Existing edge manifest/bundles and schedules are preserved. No backend code was built or changed for this release.
- Cloudflare purge succeeded for exactly two HTML URLs: the target article and its trailing-slash variant. No image or whole-site purge occurred. Ordinary public URL checks ran afterward without bypass queries.

Evidence: [deployment](storytelling-amendment-production-2026-12-13.json), [ordinary public checks](storytelling-amendment-live-2026-12-13.json). Detailed local/preview checks, SHA-1 manifest proof, build log, screenshots, and the two-URL purge list are in ignored `tmp/storytelling-amendment`; the credential-free purge receipt is `.netlify/storytelling-amendment-page-purge.json`.

## Citation measurement

Wayne's supplied baseline remains Altamira for the lead definition, with K4 for the cinematic in-between bullet and third in the source rail. A fresh signed-out Google observation at 6:09 p.m. EST again met an unusual-traffic challenge. No AI answer was observable. Recrawl is unverified; citation movement remains **unmeasured**, and the post-recrawl observation remains pending. No scheduled observation or instrumentation was added. See [measurement record](storytelling-citation-measurement-2026-12-13.json).

After recrawl, the remaining check is the same query in a fresh signed-out window, recording the lead-definition citation, K4 citation positions, and source-rail membership. Confirm surprising movement in a second fresh window. SERP readings are a vantage, not ground truth.

## Closing serving inventory

All four packet public pages remain physical build-generated HTML with **zero Netlify browsing invocations**. Existing public cache policy remains `public, max-age=3600, must-revalidate`; this release introduces no cache policy. Added Netlify browsing/transaction invocations: **0/0 per day**. Added Cloudflare application invocations: **0 per day**. Existing analytics, image delivery, and commerce meters were not remeasured and are not blended with Netlify.

Every remaining SSR route is included below. No catch-all SSR route exists; unmatched URLs retain physical CDN 404 handling.

| Remaining SSR lane / routes | Existing cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, `/admin/print/certificate/:certificateid` | Data Swapper deployment URL: `no-cache`; ordinary production perimeter: `private, max-age=0, no-store, no-cache, must-revalidate, post-check=0, pre-check=0`. Certificate source has no explicit override; authenticated effective policy was not measured. | One standing Wayne-only lane; 0 added/day. A complete measured daily total/budget is unavailable. The December 7–8 log audit counted 0 administrative markers but truncated SSR history; that observation cannot establish a complete daily budget. |
| `/api/cart/quote` | Existing SSR source: `no-store`. Prior ordinary public evidence: HTTP 410 perimeter response with a one-hour cache; not remeasured here. | Expected normal checkout calls: 0/day because checkout uses Cloudflare commerce. Direct traffic is unmeasured; 0 added/day. |

Admin live reads and writes remain dynamic under the standing budgeted exception.
