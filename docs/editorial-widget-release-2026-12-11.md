# Editorial widgets  December 11, 2026

The homepage now includes the approved Mountain Outlaw / Art of the West editorial card between the Cowboy collection widget and Explore Other Themes. Desktop theme images distribute through the available left-column body height, and their heading sits close to the first image with separation from the print card.

The Wild West page uses a separate compact variant above Featured Themes: overlapping gold ribbon, the same cream background, matching publication-name prominence, a small centered Explore → button, and tighter typography. The two-line Narrative Western Art introduction remains on the homepage only. Both cards have a 2px outer border and the italic, condensed, 75%-opacity image byline.

## Build and release scope

The full repository build passed all 28 stages and the pricing guard in 165.67 seconds, including the existing SSR, merchant, static-output and image audits. Only the two reviewed physical HTML files, their newly generated immutable assets and `/images/MO-home.webp` are overlaid onto current production. Other published HTML and pre-existing assets are preserved; the alternate Armature draft is excluded.

Both public pages remain physical build-generated HTML served with zero Netlify function invocations. No new endpoint, function-first loader, SSR route, schedule, cache policy, or Cloudflare Worker is introduced. Added dynamic browsing/transaction invocations: Netlify 0/0 per day; Cloudflare 0/0 from new dynamic code. Existing analytics and image traffic remain visit-dependent and were not remeasured.

Preview and post-purge browser checks cover desktop/mobile behavior, actual image decoding, the two correct destinations, publication-name styling, the homepage menu, and an existing SSR route. Only the homepage URL and the canonical/trailing-slash Wild West URLs are purged; no image or whole-site purge.

## Remaining SSR inventory

| Lane / route | Cache policy | Expected invocations/day |
| --- | --- | --- |
| Admin live-data lane: `/admin/GalleryDataSwapper`, `/admin/gallerydataswapper`, `/admin/print/certificate/:certificateId` and lowercase parameter alias | Data Swapper preview `no-cache`; production perimeter private/no-store/no-cache. Certificate source has no explicit override; authenticated effective policy was not remeasured. | Existing Wayne-only lane, no added volume. A complete measured daily budget is unavailable; an earlier partial-day zero observation is not a daily total. |
| `/api/cart/quote` | SSR source `no-store`; ordinary public URL retains its existing 410 perimeter response with its one-hour cache. | Normal checkout uses Cloudflare commerce: zero expected normal checkout calls to this Netlify endpoint. Direct traffic is unmeasured. No added calls. |

No catch-all SSR route exists. Existing function names, routes and runtimes are checked against production before publishing. No Git commit or push is performed.

## Confirmed production release

Published deploy `6b1c80afb5cefcb0a451736a` at 2026-12-11T23:03:04.984Z. The two ordinary public URLs pass browser checks after the purge, without bypass queries. Both card variants decode the real graphic and preserve their correct links; desktop homepage theme spacing and mobile visibility pass. The homepage menu fits on desktop and mobile. All 29 existing function names, routes and runtimes are preserved. Existing SSR spot-check: preview admin HTTP 200, production perimeter HTTP 403; the cart endpoint retains HTTP 410.

Purged exactly three explicit URL forms (homepage plus canonical and trailing-slash Wild West) in one successful batch. The earlier Armature Google sentence cleanup remains present. [Live release evidence](editorial-widget-live-2026-12-11.json).
