# Armature feature and inbound links — December 11, 2026

Published the approved review/brief at https://www.k4studios.com/The-Armature-Beneath-the-Legends at 4:20 p.m. Eastern.

Netlify deployment: `6b1c687dab25978f7e0d1dff` ([deployment](https://app.netlify.com/projects/k4studios/deploys/6b1c687dab25978f7e0d1dff)). Previous production deployment: `6b1c3b85607d6a6fca282776`.

The ten-page release contains the Armature page, Bio, Narrative Western Art, Contemporary Western Art, Narrative Vacuum, Seeing, Better Mousetrap, One-Image Movie, News/Awards, and the Essays & Writings index. The shared navigation source lists **The Armature - M.O. '26** first under Other → Essays & Writings. The index uses the full title. Bio uses its existing press paragraph; the doorway links sit with definition/thesis copy; the four reciprocal links sit near the essays' closes. News/Awards uses the supplied feature facts and Winter 2027 issue date. Wayne approved the supplied wording and formatting of those facts before release.

The article keeps all lower content visible. Its top magazine link is bold red and one point larger. No delayed reveal was added. The alternate `-v2` review URL was not included in this release; original version backups remain local.

## Validation and release scope

- The normal repository build passed all 28 stages and its pricing guard in 167.30 seconds. Existing SSR and merchant/static-output guards passed. An isolated ten-page Astro build generated the public HTML used for this release; these pages are physical files, not SSR.
- The release overlays those ten pages and their assets on the previous production files. The preview file audit confirms every unrelated public file, including homepage HTML, retains its original SHA1. Homepage teaser/carousel content was not edited or replaced. Existing cached pages outside this release retain their previous navigation bundle until a later full-site publish.
- The preview retains all 29 existing function names, routes, and runtimes. Existing backend bundles were repackaged through the normal CLI; no new function or endpoint was introduced. The initial manifest-only preview was not published because Netlify required existing bundles to be uploaded again.
- Exact supplied inbound copy and canonical hrefs passed on all nine referring pages. The article passed description checks across meta, Open Graph, Twitter, and Article/WebPage JSON-LD, plus citation/isBasedOn, publication date, and indexability checks.
- Desktop/mobile browser checks confirm the requested menu label fits on one line, all three real artwork photographs decode, the magazine graphic loads, and the top CTA uses the approved red and larger type. No browser page errors or public Netlify function requests were observed during the article check.
- Homepage returned HTTP 200. The preview's admin Data Swapper SSR shell returned HTTP 200; the ordinary production admin URL returned its existing HTTP 403 perimeter response both before and after release. `/api/cart/quote` returned its pre-existing public HTTP 410 response on both production and preview; that response does not demonstrate execution of the quote function.
- Purged exactly 20 explicit page URLs: ten affected canonical URLs plus their trailing-slash variants. No image or whole-site purge. Ordinary public URLs were verified after the purge without bypass queries.

Evidence: [preview](armature-inbound-preview-2026-12-11.json), [post-purge live checks](armature-inbound-live-2026-12-11.json), and [production deployment record](armature-inbound-production-release-2026-12-11.json). Detailed file-preservation audit, screenshots, and the purge URL list are in ignored `tmp/armature-inbound-release`; the credential-free purge result is `.netlify/armature-inbound-page-purge.json`.

## Serving inventory

All ten released public pages are physical build-generated HTML served without Netlify SSR invocations. No new request-time public API, function-first loader, schedule, cache policy, or Cloudflare Worker was introduced. Added Netlify browsing/transaction invocations from new dynamic code: **0/0 per day**. Existing Cloudflare image delivery and analytics remain unchanged; visit-dependent traffic was not remeasured and is not blended into Netlify's meter.

The complete remaining SSR inventory, confirmed against the published function routing metadata:

| Lane / route | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId`, and the lowercase parameter alias | Data Swapper preview response: `no-cache`; production perimeter response: private/no-store/no-cache. Certificate source has no explicit cache override; its effective authenticated response was not remeasured. | Existing Wayne-only lane; no added volume. A prior December 8 partial-day accounting observed zero admin markers across 29 functions. A complete measured daily total is unavailable; it would be inaccurate to present that partial observation as a daily budget. |
| `/api/cart/quote` | SSR source: `no-store`. Current ordinary public URL returns the existing 410 perimeter response with its existing one-hour cache policy before the SSR endpoint. | Normal checkout uses Cloudflare commerce, so expected normal checkout calls to this Netlify endpoint remain zero; direct function traffic is unmeasured. No additional calls are introduced by these pages. |

There is no catch-all SSR function route. Unmatched URLs retain the existing physical CDN 404 handling. No Git commit or push was performed.
